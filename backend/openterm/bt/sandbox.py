"""Strategy sandbox (spec decision E): an allowlist for imports, a denylist for attributes, plus a runtime guard.
Defence in depth, not a kernel sandbox: strategies run in a job worker with a time limit, a memory cap and no network.

Three layers (audit D-1 found that the first one alone can be walked around: `dataclasses.sys.modules["os"]` is just
attribute access on an allowed module):
1. `check(code)` is pure (the server calls it before saving or running): imports must be on an allowlist and attribute
   names that lead to the operating system (`sys`, `os`, `builtins`, `modules`, `compat`, `popen`, ...) are refused.
2. `load(code)` runs in the worker: restricted builtins, a guarded `__import__`, sockets disabled for the worker's life.
3. A Python audit hook (`sys.addaudithook`: the interpreter reports every file open, process start, socket and so on
   to the hook, which may veto it). While strategy code runs (`strict()`), it vetoes anything that touches the machine,
   even if layers 1 and 2 were somehow bypassed. A hook can never be removed once added, so it only acts while
   `strict()` is active: the job's own file reads and the rest of the worker are unaffected.

Gemini audit C-01 (2026-11, reproduced) walked around all three at once: `typing.get_type_hints(SomeClass)` evaluates
the class's annotation STRINGS with the class's own `__dict__` as globals (Python 3.12 swaps the namespaces on purpose so
class attributes win). That dict has no `__builtins__`, so `eval` supplies the REAL builtins and `__import__('os')` works.
The annotation then started a thread, and layer 3 is per thread. Fixes: the evaluators are refused by name (layer 1),
starting a thread is a refused audit event (layer 3, so anything that does get evaluated still cannot leave the guard),
`type()` takes one argument only (three arguments build a class with bases, which layer 1 forbids), and `generate`'s
result is copied into a plain dict while the guard is still on.
Strict per thread (not process-wide) on purpose: the test runner and any future worker helper have their own threads
that must keep working while a strategy runs.

A separate "no subscript on module objects" rule (the audit's idea) is not needed: indexing a module is only dangerous
after reaching `sys.modules`, and the `sys` / `modules` attribute names are refused in layer 1. A blanket rule would
also break `np.r_[...]` and `typing.Dict[...]`.
"""

from __future__ import annotations

import ast
import contextlib
import os
import threading

ALLOWED_MODULES = {"numpy", "pandas", "math", "statistics", "typing", "dataclasses", "functools", "itertools",
                   "collections", "collections.abc", "datetime"}
BLOCKED_NAMES = {"open", "exec", "eval", "compile", "__import__", "globals", "locals", "vars", "getattr", "setattr",
                 "delattr", "input", "breakpoint", "help", "exit", "quit", "memoryview", "__builtins__", "__loader__",
                 "__spec__", "classmethod", "staticmethod", "property"}
# File, network and code-loading entry points reachable through numpy / pandas attributes.
BLOCKED_ATTRS = {"to_csv", "to_pickle", "to_parquet", "to_json", "to_excel", "to_sql", "to_hdf", "to_feather",
                 "to_html", "to_latex", "to_markdown", "to_clipboard", "to_xml", "to_stata", "to_orc", "load", "save",
                 "savez", "savez_compressed", "savetxt", "loadtxt", "genfromtxt", "fromfile", "tofile", "memmap",
                 "DataSource", "ctypeslib", "eval", "query", "system", "f2py", "testing", "show_config", "io",
                 "HDFStore", "ExcelWriter", "ExcelFile", "lib", "frombuffer", "fromregex", "options", "set_option",
                 "api", "plotting", "plot", "format", "format_map"}
# Audit D-1: the dangerous builtins again as attributes (`builtins.exec`), and every name that reaches the operating
# system through an allowed module (`dataclasses.sys`, `typing.sys`, `pandas.compat.os`, `sys.modules[...]`).
# Left out on purpose because honest strategies use them as ordinary names: `.open` (the OHLC column: `bar.open`),
# `.replace`, `.rename`, `.remove`, `.signal`, `.code`, `.types`, `.input`.
BLOCKED_ATTRS |= {"exec", "eval", "compile", "getattr", "setattr", "delattr", "globals", "locals", "vars",
                  "breakpoint", "memoryview"}
BLOCKED_ATTRS |= {"sys", "os", "builtins", "compat", "subprocess", "modules", "popen", "environ", "listdir", "scandir",
                  "unlink", "rmdir", "mkdir", "makedirs", "startfile", "spawn", "execv", "fork", "socket", "ctypes",
                  "importlib", "inspect", "pickle", "shutil", "pathlib", "tempfile", "threading", "multiprocessing",
                  "marshal", "pty", "winreg", "msvcrt", "webbrowser", "urllib"}
# Audit C-01: functions that turn an annotation STRING into running code. `from typing import Dict` stays fine.
BLOCKED_ATTRS |= {"get_type_hints", "ForwardRef", "evaluate_forward_ref", "get_annotations"}
MAX_CODE = 100_000


class SandboxError(ValueError):
    pass


def _blocked_attr(name: str) -> bool:
    return name.startswith(("_", "read_")) or name in BLOCKED_ATTRS


class _Checker(ast.NodeVisitor):
    def visit_Import(self, node: ast.Import) -> None:
        for a in node.names:
            if a.name not in ALLOWED_MODULES:
                raise SandboxError(f"LINE {node.lineno}: IMPORT {a.name} IS NOT ALLOWED "
                                   f"(allowed: {', '.join(sorted(ALLOWED_MODULES))})")

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        if node.level or node.module not in ALLOWED_MODULES:
            raise SandboxError(f"LINE {node.lineno}: IMPORT FROM {node.module or '.'} IS NOT ALLOWED")
        for a in node.names:
            if a.name == "*":
                raise SandboxError(f"LINE {node.lineno}: 'import *' IS NOT ALLOWED")
            if _blocked_attr(a.name) or a.name in BLOCKED_NAMES:
                raise SandboxError(f"LINE {node.lineno}: {node.module}.{a.name} IS NOT ALLOWED")

    def visit_Name(self, node: ast.Name) -> None:
        if node.id in BLOCKED_NAMES or node.id.startswith("__"):
            raise SandboxError(f"LINE {node.lineno}: {node.id} IS NOT ALLOWED")

    def visit_Attribute(self, node: ast.Attribute) -> None:
        if _blocked_attr(node.attr):
            raise SandboxError(f"LINE {node.lineno}: .{node.attr} IS NOT ALLOWED")
        self.generic_visit(node)

    def _no_decorators(self, node) -> None:
        if node.decorator_list:
            raise SandboxError(f"LINE {node.lineno}: DECORATORS ARE NOT ALLOWED")

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        self._no_decorators(node)
        if node.name.startswith("__") and node.name not in ("__init__",):
            raise SandboxError(f"LINE {node.lineno}: METHOD {node.name} IS NOT ALLOWED")
        self.generic_visit(node)

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        self._no_decorators(node)
        if node.bases or node.keywords:
            raise SandboxError(f"LINE {node.lineno}: CLASS {node.name} MUST NOT HAVE BASES OR KEYWORDS")
        self.generic_visit(node)

    def visit_Global(self, node: ast.Global) -> None:
        raise SandboxError(f"LINE {node.lineno}: 'global' IS NOT ALLOWED")

    def visit_Await(self, node: ast.Await) -> None:
        raise SandboxError(f"LINE {node.lineno}: 'await' IS NOT ALLOWED")


def check(code: str) -> ast.Module:
    if not isinstance(code, str) or not code.strip():
        raise SandboxError("EMPTY STRATEGY")
    if len(code) > MAX_CODE:
        raise SandboxError(f"STRATEGY IS TOO LONG ({MAX_CODE // 1000} KB MAX)")
    try:
        tree = ast.parse(code, "<strategy>")
    except SyntaxError as e:
        raise SandboxError(f"LINE {e.lineno}: SYNTAX ERROR: {e.msg}") from None
    _Checker().visit(tree)
    engine = next((n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "SignalEngine"), None)
    if engine is None or not any(isinstance(n, ast.FunctionDef) and n.name == "generate" for n in engine.body):
        raise SandboxError("A STRATEGY DEFINES class SignalEngine WITH def generate(self, data_map)")
    return tree


# --- worker side ---------------------------------------------------------------------------------------------------

SAFE_BUILTINS = ["abs", "all", "any", "bool", "dict", "divmod", "enumerate", "filter", "float", "frozenset", "int",
                 "isinstance", "issubclass", "iter", "len", "list", "map", "max", "min", "next", "object", "pow",
                 "print", "range", "repr", "reversed", "round", "set", "slice", "sorted", "str", "sum", "tuple",
                 "zip", "hash", "chr", "ord", "callable", "bytes", "bytearray", "super",
                 "Exception", "ValueError", "TypeError", "KeyError", "IndexError", "ZeroDivisionError",
                 "ArithmeticError", "StopIteration", "RuntimeError", "NotImplementedError", "AttributeError",
                 "__build_class__"]


def _one_arg_type(obj, *rest):
    """`type(x)` (what strategies use it for: a type check). `type(name, bases, dict)` builds a class with bases and
    any method names, which layer 1 forbids in `class` statements (audit C-01), so it is refused here."""
    if rest:
        raise TypeError("type(name, bases, dict) IS NOT ALLOWED IN STRATEGIES")
    return type(obj)


def _refuse_network(*_a, **_k):
    raise OSError("NETWORK DISABLED IN STRATEGIES")


class _NoSocket:
    """Stands in for `socket.socket`. A class, not a function: `ssl` subclasses `socket.socket` when it is imported, and
    subclassing a function raises TypeError (audit M-09). Creating one (or a subclass) still fails."""

    def __init__(self, *_a, **_k) -> None:
        _refuse_network()


def disable_network() -> None:
    """Sockets are off for the rest of this worker's life (workers never need the network: the server fetches data).
    `_socket.socket` (the C module underneath) is not patched here; layer 3 refuses it while strategy code runs."""
    import socket

    socket.socket = _NoSocket
    for name in ("create_connection", "getaddrinfo", "gethostbyname", "socketpair", "fromfd"):
        if hasattr(socket, name):
            setattr(socket, name, _refuse_network)


# --- layer 3: the runtime guard ------------------------------------------------------------------------------------

_state = threading.local()  # .strict = how many strict() blocks this thread is inside; .busy = the hook is working
_hook_installed = False
_read_roots: tuple[str, ...] = ()
_tz_roots: tuple[str, ...] = ()

# Audit events strategy code never needs. Matched by prefix ("os.exec" covers os.execv, os.execve, ...).
REFUSED_EVENTS = ("subprocess.", "os.system", "os.exec", "os.spawn", "os.posix_spawn", "os.fork", "os.forkpty",
                  "os.startfile", "os.kill", "os.killpg", "os.remove", "os.rename", "os.mkdir", "os.rmdir", "os.chmod",
                  "os.chown", "os.truncate", "os.link", "os.symlink", "os.utime", "os.chdir", "os.putenv",
                  "os.unsetenv", "os.mkfifo", "os.mknod", "shutil.", "socket.", "ctypes.", "winreg.", "msvcrt.",
                  "webbrowser.", "urllib.", "http.client.", "ftplib.", "smtplib.", "pty.", "sys.addaudithook",
                  # Audit C-01: strict() is per thread, so a thread started from strategy code would run unguarded.
                  # The event fires in the starting thread (which is strict), so refusing it closes that door.
                  "_thread.start_new_thread")


def _norm(path: str) -> str:
    return os.path.normcase(os.path.realpath(path))


def _compute_read_roots() -> tuple[str, ...]:
    """Where pandas / numpy may legitimately read inside strategy code (lazy imports, time-zone data): the Python
    install and its packages. Never the project folder or the user's folders (`.env`, the database)."""
    import site
    import sys

    roots = {sys.prefix, sys.base_prefix, sys.exec_prefix, sys.base_exec_prefix}
    with contextlib.suppress(Exception):
        roots.update(site.getsitepackages())
    return tuple(sorted({_norm(r) for r in roots if r}))


def _compute_tz_roots() -> tuple[str, ...]:
    """The system time-zone folders (`/usr/share/zoneinfo` and friends on Linux and macOS, none on Windows).

    `zoneinfo` looks there BEFORE the `tzdata` package, and pandas opens a zone file lazily, so `tz_localize` inside a
    strategy opens a file outside the Python install. These folders hold public time-zone data only.
    We take the list compiled into Python, not `zoneinfo.TZPATH`: that one also reads the PYTHONTZPATH environment
    variable, and an environment variable must not be able to widen this guard."""
    import sysconfig

    paths = (sysconfig.get_config_var("TZPATH") or "").split(os.pathsep)
    # Only absolute paths: an empty entry would resolve to the current folder (the project).
    return tuple(sorted({_norm(p) for p in paths if os.path.isabs(p)}))


def _under(path, roots: tuple[str, ...]) -> bool:
    if isinstance(path, bytes):
        path = os.fsdecode(path)
    if not isinstance(path, str):  # an open file descriptor or None: nothing in a strategy needs one
        return False
    full = _norm(path)  # follows links and "..", so a path cannot start in an allowed folder and end outside it
    return any(full == r or full.startswith(r + os.sep) for r in roots)


def _write_intent(mode, flags) -> bool:
    if isinstance(mode, str):
        return any(c in mode for c in "wax+")
    if isinstance(flags, int):
        return bool(flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC))
    return False


def _audit(event: str, args: tuple) -> None:
    if not getattr(_state, "strict", 0) or getattr(_state, "busy", False):
        return
    if event == "open" or event in ("os.listdir", "os.scandir"):
        _state.busy = True  # the path checks below must not trigger this hook again
        try:
            if event == "open" and _write_intent(args[1] if len(args) > 1 else None, args[2] if len(args) > 2 else None):
                raise PermissionError("WRITING FILES IS NOT ALLOWED IN STRATEGIES")
            # Time-zone files may be opened for reading, never listed: `zoneinfo` asks for one file by name.
            roots = _read_roots + _tz_roots if event == "open" else _read_roots
            if not _under(args[0] if args else None, roots):
                raise PermissionError(f"{event.upper()} IS NOT ALLOWED IN STRATEGIES")
        finally:
            _state.busy = False
        return
    if event.startswith(REFUSED_EVENTS):
        raise PermissionError(f"{event.upper()} IS NOT ALLOWED IN STRATEGIES")


@contextlib.contextmanager
def strict():
    """While active, the audit hook vetoes file, process and network access (layer 3). Re-entrant, per thread."""
    import sys

    global _hook_installed, _read_roots, _tz_roots
    if not _hook_installed:
        _read_roots = _compute_read_roots()
        _tz_roots = _compute_tz_roots()
        sys.addaudithook(_audit)
        _hook_installed = True
    _state.strict = getattr(_state, "strict", 0) + 1
    try:
        yield
    finally:
        _state.strict -= 1


class Guarded:
    """What `load` returns: the strategy's SignalEngine, whose `generate` always runs under `strict()`."""

    def __init__(self, engine) -> None:
        self._engine = engine

    def generate(self, data_map):
        with strict():
            out = self._engine.generate(data_map)
            # Copy into a plain dict INSIDE the guard: the caller iterates the result after strict() has ended, so a
            # result whose own methods ran strategy code would run it unguarded (audit C-01).
            if isinstance(out, dict):
                out = {k: v for k, v in dict.items(out)}
            return out


def load(code: str):
    """-> a Guarded SignalEngine. Call `check` first; this repeats it so the worker never trusts the caller."""
    import builtins

    check(code)
    disable_network()
    real_import = builtins.__import__

    def guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
        if level or name not in ALLOWED_MODULES:
            raise ImportError(f"IMPORT {name} IS NOT ALLOWED")
        return real_import(name, globals, locals, fromlist, level)

    safe = {k: getattr(builtins, k) for k in SAFE_BUILTINS if hasattr(builtins, k)}
    safe["__import__"] = guarded_import
    safe["type"] = _one_arg_type
    env = {"__builtins__": safe, "__name__": "strategy"}
    with strict():  # module-level code and __init__ are strategy code too
        exec(compile(code, "<strategy>", "exec"), env)  # noqa: S102 - checked above, restricted builtins
        return Guarded(env["SignalEngine"]())
