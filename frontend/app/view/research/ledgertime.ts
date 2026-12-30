// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The ledger's days and times: "26/12" and "26/12, 09:33", with the year when it is not this one. A `read_on` string
// is read as written (no time zone), and gets no time it does not have.

const two = (n: number | string) => String(n).padStart(2, "0");

function day(year: number, month: number | string, date: number | string, now: number): string {
    const short = `${two(date)}/${two(month)}`;
    return year === new Date(now).getFullYear() ? short : `${short}/${year}`;
}

export function dayMonth(ts: number, now = Date.now()): string {
    const d = new Date(ts);
    return day(d.getFullYear(), d.getMonth() + 1, d.getDate(), now);
}

export function dayMonthTime(ts: number, now = Date.now()): string {
    const d = new Date(ts);
    return `${dayMonth(ts, now)}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// "2026-12-26" or "2026-12-26 09:33"
const READ_ON = /^(\d{4})-(\d{1,2})-(\d{1,2})(?: (\d{1,2}):(\d{2}))?$/;

/** the day of a `read_on`; one that is not a date is shown as written */
export function readOnDay(readOn: string, now = Date.now()): string {
    const m = READ_ON.exec(readOn);
    return m ? day(Number(m[1]), m[2], m[3], now) : readOn;
}

/** the day of a `read_on`, with its time when it has one */
export function readOnDayTime(readOn: string, now = Date.now()): string {
    const m = READ_ON.exec(readOn);
    if (m?.[4] == null) {
        return readOnDay(readOn, now);
    }
    return `${readOnDay(readOn, now)}, ${two(m[4])}:${m[5]}`;
}
