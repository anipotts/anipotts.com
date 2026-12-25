import { ADMIN_TIME_ZONE } from "../workspace/format";

const DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: ADMIN_TIME_ZONE,
  year: "numeric",
  month: "long",
  day: "numeric",
});
/** The day of an instant, written as every other date in the wiki. */
export const wikiDay = (at: string) => DAY.format(new Date(at));

export const readingTime = (words: number) =>
  `${Math.max(1, Math.round(words / 230))} min read`;

export const counted = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
