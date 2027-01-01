/**
 * The lessons of the help page. One text, two uses: the page lists the steps to read, and "Show me" plays them on the real screen,
 * with a frame round the thing each step is about (`at`). studio-help.spec.ts plays every lesson and fails when a step points at nothing.
 */
import { openDialog } from "../Dialog";
import { openSearch, run } from "../actions";
import { closeDrawer, openSide } from "../state";
import type { IconName } from "../icons";

export interface Step {
  title: string;
  text: string;
  /** Where the thing is: the first of these that is on the screen. */
  at?: string[];
  /** Puts it on the screen. */
  go?: () => void;
}
export interface Lesson {
  id: string;
  icon: IconName;
  title: string;
  /** What the reader can do afterwards. */
  learn: string;
  steps: Step[];
}

const id = (x: string) => `[data-testid="${x}"]`;
const chart = (text: string) => () => { closeDrawer(); openDialog.set(() => null); run(text); };
const MAIN = [".st-main"];
const DRAWER = [id("studio-drawer"), ".st-main"];

export const LESSONS: Lesson[] = [
  { id: "tour", icon: "home", title: "A look around", learn: "Know what every part of the screen is for.", steps: [
    { title: "The chart", text: "The middle shows the price of one company. Turn the mouse wheel to zoom. Hold the button and drag to move through time.", at: MAIN, go: chart("AAPL GP") },
    { title: "Search", text: "This is the way to everything. Press Ctrl+K, or just start typing: a company, a screen or a question. Then press Enter.", at: [id("studio-symbol")] },
    { title: "Chart tools", text: "The top row changes the chart: how long each candle is, how it is drawn, and which indicators are on it.", at: [id("studio-top")] },
    { title: "Drawing tools", text: "Lines, shapes and notes. Choose one, then click on the chart. Ctrl+Z takes it back.", at: [id("studio-left")] },
    { title: "About this company", text: "These tabs show its accounts, owners, news and more. The chart stays one click away.", at: [id("company-tabs")] },
    { title: "Time and practice", text: "The bottom row sets how far back the chart goes. The strategy tester and paper trading open from here too.", at: [id("studio-bottom")] },
    { title: "Everything else", text: "Your list, alerts, news, calendar, screener and portfolio. All apps holds every other screen.", at: [id("studio-rail")] },
    { title: "Help", text: "This guide is always here. Each lesson can show itself on the screen, like this one.", at: [id("rail-HELP")] },
  ] },
  { id: "company", icon: "company", title: "Look up a company", learn: "Find its price, accounts and news.", steps: [
    { title: "Type its name", text: "Press Ctrl+K and type “tata consultancy” or “TCS”. Choose the line you want. Companies in India end in .NS for NSE and .BO for BSE.", at: [id("studio-symbol")], go: chart("TCS.NS GP") },
    { title: "Open its page", text: "Each tab is a part of the company: what it does, its accounts, who owns it, what analysts say.", at: [id("company-tabs")] },
    { title: "Read the accounts", text: "Money earned, profit and debt, year by year. Green and red show the change from the year before.", at: MAIN, go: chart("TCS.NS FA") },
    { title: "Go back", text: "Press Chart in the same row. In any table a company's name is a link: click it to see the company.", at: [id("company-tabs"), ".st-page .st-tl"] },
  ] },
  { id: "chart", icon: "candles", title: "Read a chart", learn: "Know what the candles say.", steps: [
    { title: "One candle is one piece of time", text: "On a daily chart it is one day. Its body runs from the first price to the last. Green means it ended higher, red lower. The thin lines show the highest and the lowest price.", at: MAIN, go: chart("AAPL GP 6M") },
    { title: "Point at a candle", text: "The line at the top left tells you its numbers: O is the first price, H the highest, L the lowest and C the last.", at: [".st-lg", ".st-main"] },
    { title: "How far back", text: "From one day to all years. 1Y is a good start.", at: [id("studio-bottom")] },
    { title: "Another way to draw it", text: "Here you choose the length of a candle and the type of chart. A line chart is the easiest to read.", at: [id("studio-top")] },
    { title: "How much did it change?", text: "Hold Shift, press on one date and pull to another. You see the change in price and in percent. The ruler button does the same.", at: ['[aria-label="Measure"]', ".st-main"] },
    { title: "More with the right button", text: "Right-click on the chart to set an alert at that price, or to change its look.", at: MAIN },
  ] },
  { id: "indicators", icon: "indicators", title: "Add an indicator", learn: "Put an average on a chart and take it off again.", steps: [
    { title: "What it is", text: "An indicator is a sum worked out from past prices. The most used is the moving average: the mean price of the last days. It shows the direction without the noise.", at: MAIN, go: chart("AAPL GP 1Y") },
    { title: "Open the list", text: "Press Indicators and type “sma 50” for an average of 50 days. Switch it on.", at: ['[title="Indicators and formulas"]'] },
    { title: "Take it off", text: "Each one has a line at the top left of the chart. The eye hides it, the cross removes it.", at: [".st-lg", ".st-main"], go: chart("AAPL GP 1Y SMA50") },
  ] },
  { id: "draw", icon: "trend", title: "Draw on a chart", learn: "Mark a level or a trend.", steps: [
    { title: "Choose a tool", text: "Hold the pointer over a button to read its name. The small arrow shows more of the same kind.", at: [id("studio-left")], go: chart("AAPL GP 1Y") },
    { title: "Click on the chart", text: "A line needs two clicks: where it starts and where it ends. A level needs one.", at: MAIN },
    { title: "Change it", text: "Click a drawing to change its colour, move it or delete it. Drawings are kept with the company.", at: MAIN },
  ] },
  { id: "watch", icon: "watchlist", title: "Keep a list", learn: "Follow the prices you care about.", steps: [
    { title: "Open your list", text: "It stands beside the chart. Press Add a company and type a name.", at: [id("studio-side")], go: () => { closeDrawer(); openSide("watch"); } },
    { title: "Use it", text: "Click a line and the chart shows that company. Right-click a line to flag it or take it off.", at: [id("studio-side")] },
  ] },
  { id: "alert", icon: "alert", title: "Set an alert", learn: "Be told when a price or a headline arrives.", steps: [
    { title: "Press Alert", text: "Choose what to wait for: a price, a big move in a day, or a word in the news. Then create it.", at: ['[title="Tell me when the price gets somewhere"]'], go: chart("AAPL GP") },
    { title: "See them all", text: "Your alerts and what they did are listed here. Alerts work while OpenTerm is running.", at: [id("studio-side")], go: () => openSide("alerts") },
    { title: "On your phone", text: "Settings, Keys has Telegram, email, Slack and Discord. Once one is set, alerts can go there.", at: [id("studio-rail")] },
  ] },
  { id: "screen", icon: "radar", title: "Find companies", learn: "Search the whole market by rules.", steps: [
    { title: "Open the screener", text: "It starts with every US company. Switch it to India at the top.", at: DRAWER, go: () => run("EQS") },
    { title: "Add a rule", text: "For example: market value above 10 billion, or price to earnings below 15. The list gets shorter at once.", at: DRAWER },
    { title: "Read the list", text: "Click a title to sort by it. Click a company to open it.", at: DRAWER },
  ] },
  { id: "paper", icon: "ticket", title: "Practise trading", learn: "Buy and sell with simulated money.", steps: [
    { title: "Open paper trading", text: "You start with simulated money. OpenTerm can never send a real order, so nothing can go wrong here.", at: [id("studio-dock"), id("studio-drawer"), ".st-main"], go: () => run("ORD") },
    { title: "Buy", text: "Press Buy, type how many, then Review. Nothing is sent until you confirm.", at: [id("studio-dock"), id("studio-drawer"), ".st-main"] },
    { title: "See how it goes", text: "Positions shows what you hold and what you gained or lost. Close sells it again.", at: [id("studio-dock"), id("studio-drawer"), ".st-main"] },
  ] },
  { id: "test", icon: "flask", title: "Test an idea", learn: "See what a rule would have done in the past.", steps: [
    { title: "Open the strategy tester", text: "It takes the company on the chart. Choose a ready-made rule and run it.", at: [id("studio-dock"), id("studio-drawer"), ".st-main"], go: () => run("BT") },
    { title: "Read the result", text: "Compare it with just holding the share. A good past is not a promise: many rules only fit the years they were tested on.", at: [id("studio-dock"), id("studio-drawer"), ".st-main"] },
  ] },
  { id: "india", icon: "rupee", title: "Follow India", learn: "Get the most out of Indian markets.", steps: [
    { title: "Who is buying", text: "What foreign and Indian funds bought and sold, day by day.", at: DRAWER, go: () => run("FLOWS") },
    { title: "More from the NSE", text: "Settings, Data has a switch for filings, holders, results dates and options from the NSE website.", at: [id("studio-rail")] },
    { title: "Live prices from Zerodha", text: "Settings, Logins connects your Zerodha account. OpenTerm only reads: it cannot place an order.", at: [id("studio-rail")] },
  ] },
  { id: "news", icon: "news", title: "News and dates", learn: "Know what happened and what is coming.", steps: [
    { title: "Top stories", text: "Headlines from many papers. The tabs show one company, trends and filings.", at: DRAWER, go: () => run("N TOP") },
    { title: "Results dates", text: "Which companies report, and when. Prices often jump on these days.", at: DRAWER, go: () => run("ERN") },
  ] },
  { id: "ai", icon: "spark", title: "Ask the AI", learn: "Get an answer with its sources.", steps: [
    { title: "Ask in your own words", text: "For example: “Compare the profit of TCS and Infosys”. It looks the numbers up and shows where each came from.", at: DRAWER, go: () => run("AI") },
    { title: "Check what it says", text: "UNGROUNDED above an answer means it looked nothing up. Do not rely on that one.", at: DRAWER },
    { title: "Choose which AI answers", text: "Settings, AI. You need a key. OpenRouter has free models.", at: [id("studio-rail")] },
  ] },
  { id: "save", icon: "layout", title: "Keep your screen", learn: "Save tabs and charts, and open them again.", steps: [
    { title: "Several charts", text: "This button puts two, four or more charts side by side.", at: ['[aria-label="Charts side by side"]', id("studio-top")], go: chart("AAPL GP") },
    { title: "Save", text: "Press Save, or Ctrl+S, and give it a name. The arrow beside it opens what you saved.", at: ['[aria-label="Save or open a layout"]', id("studio-top")] },
  ] },
];

export const lessonOf = (x: string): Lesson | undefined => LESSONS.find((l) => l.id === x);
/** Puts an example in the search box, so the reader sees how it is typed and presses Enter. */
export const tryIt = (text: string): void => openSearch(text);
