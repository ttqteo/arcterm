// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The study tips (docs/superpowers/specs/2026-12-09-study-tips-design.md, decisions 3, 5, 10 and 11): the one place their text
// is written. The Tips tab, the line under a Fix, the reading card, the review card and the day's tip all draw from here and
// point at a tip by its id; wavesrv knows only the two Reading ids it may store (pkg/study, `read-skim` and
// `read-long-sentence`) and the mistake kind ids. Explanations are Vietnamese, examples and headings English. Pure: no React,
// no Wave runtime.

export type TipSectionId = "reading" | "words" | "mistakes" | "writing" | "routine";

export type TipSection = {
    id: TipSectionId;
    /** The section's heading on the Tips tab (English). */
    heading: string;
    /** The same in Vietnamese, the small line beside it. */
    title: string;
};

export type Tip = {
    /** Stable: a tip is opened by it (`openStudyTab("tips", id)`, `study:tips#<id>`) and a stored note may carry it. */
    id: string;
    section: TipSectionId;
    /** A short English name. */
    title: string;
    /** The explanation: Vietnamese, one to three sentences. */
    body: string;
    /** The one sentence the line under a Fix, the reading card and the day's tip draw. Vietnamese. */
    summary: string;
    /** An English example, when one helps. */
    example?: string;
};

export const TIP_SECTIONS: TipSection[] = [
    { id: "reading", heading: "Reading", title: "Đọc" },
    { id: "words", heading: "Learning words", title: "Học từ" },
    { id: "mistakes", heading: "Common mistakes", title: "Lỗi hay gặp" },
    { id: "writing", heading: "Writing and speaking", title: "Viết và nói" },
    { id: "routine", heading: "20 minutes a day", title: "Lịch 20 phút mỗi ngày" },
];

export const TIPS: Tip[] = [
    // Reading
    {
        id: "read-skim",
        section: "reading",
        title: "Skim the layout first",
        body: "Đọc bố cục trước: tiêu đề, câu đầu mỗi đoạn và phần kết luận. Biết bài nói về gì rồi mới đọc chi tiết thì câu khó đỡ khó hơn nhiều.",
        summary: "Đọc tiêu đề, câu đầu mỗi đoạn và kết luận trước, rồi mới đọc chi tiết.",
        example: "Title → first sentence of each paragraph → conclusion → then the details.",
    },
    {
        id: "read-guess",
        section: "reading",
        title: "Guess before you look up",
        body: "Gặp từ lạ thì đọc hết câu và đoán nghĩa trước, tra sau để kiểm tra. Đoán đúng hay sai đều giúp từ đó nhớ lâu hơn là tra ngay.",
        summary: "Gặp từ lạ, đọc hết câu và đoán nghĩa trước, rồi mới tra để kiểm tra.",
        example: "The deploy was flaky, so we added a retry. → flaky ≈ not reliable.",
    },
    {
        id: "read-second-time",
        section: "reading",
        title: "Look it up the second time",
        body: "Chỉ tra từ khi gặp lại lần thứ hai. Từ chỉ xuất hiện một lần thì thường không đáng công tra; từ xuất hiện lại là từ bài này cần.",
        summary: "Chỉ tra từ gặp lại lần thứ hai; từ xuất hiện một lần thì cứ đọc tiếp.",
    },
    {
        id: "read-long-sentence",
        section: "reading",
        title: "Long sentence: subject and verb first",
        body: "Gặp câu dài thì tìm chủ ngữ và động từ chính trước, rồi gạch bớt các mệnh đề that… và which…. Phần lõi còn lại, ngắn, là ý chính của câu.",
        summary: "Câu dài thì tìm chủ ngữ và động từ chính, gạch bớt các mệnh đề that… và which….",
        example: "The engineer (who fixed the bug that crashed the parser) deployed the patch. → engineer + deployed",
    },
    {
        id: "read-reread",
        section: "reading",
        title: "Read a good text twice",
        body: "Một bài hay thì đọc lại lần hai, lần ba. Lần đầu lấy ý, các lần sau để ý cách người viết diễn đạt, rồi mượn dùng.",
        summary: "Bài hay thì đọc lại lần hai, lần ba để để ý cách diễn đạt.",
    },

    // Learning words
    {
        id: "words-chunks",
        section: "words",
        title: "Learn words in chunks",
        body: "Học cụm đi cùng nhau, đừng học từ lẻ. Cả cụm vào đầu một lần thì khi nói bạn không phải ghép từng chữ.",
        summary: "Học cả cụm đi cùng nhau, đừng học từ lẻ.",
        example: "raise an issue · run into a problem · take effect",
    },
    {
        id: "words-sentence",
        section: "words",
        title: "Keep the original sentence",
        body: "Chép nguyên câu gốc cùng từ, đừng chỉ chép nghĩa. Câu cho biết từ đi với từ nào và dùng trong tình huống nào.",
        summary: "Chép nguyên câu gốc cùng từ, không chỉ chép nghĩa.",
    },
    {
        id: "words-spaced",
        section: "words",
        title: "Review at growing gaps",
        body: "Ôn giãn dần: sau 1 ngày, 3 ngày, 1 tuần, rồi 1 tháng. Ôn đúng lúc sắp quên thì nhớ lâu hơn ôn dồn một lần.",
        summary: "Ôn giãn dần: sau 1 ngày, 3 ngày, 1 tuần, 1 tháng.",
    },
    {
        id: "words-own-sentence",
        section: "words",
        title: "Use it in a sentence of your own",
        body: "Đặt một câu về việc của chính mình với từ vừa học. Từ nào bạn đã dùng được cho việc thật thì mới là từ của bạn.",
        summary: "Đặt một câu về việc của chính bạn với từ vừa học.",
        example: "I raised an issue about the flaky test.",
    },

    // Common mistakes: one tip per kind with a row in the table (MISTAKE_KINDS), the ids are `mistake-<kind>`
    {
        id: "mistake-article",
        section: "mistakes",
        title: "Don't drop a / the",
        body: "Danh từ đếm được số ít thường cần a hoặc the đứng trước. Dùng a khi nhắc lần đầu hoặc nói một cái bất kỳ, dùng the khi người nghe đã biết là cái nào.",
        summary: "Danh từ đếm được số ít cần a hoặc the: a khi nhắc lần đầu, the khi cả hai đã biết là cái nào.",
        example: "I found a bug. → The bug is in the parser.",
    },
    {
        id: "mistake-plural",
        section: "mistakes",
        title: "Mark the plural",
        body: "Tiếng Việt không đổi danh từ khi có nhiều hơn một, tiếng Anh thì có. Sau two, many, several, all… thêm -s (hoặc -es) cho danh từ.",
        summary: "Nhiều hơn một thì danh từ thêm -s (hoặc -es): two tests, many bugs.",
        example: "two tests · many problems · several branches",
    },
    {
        id: "mistake-third-s",
        section: "mistakes",
        title: "Add -s after he, she, it",
        body: "Hiện tại đơn với chủ ngữ ngôi thứ ba số ít (he, she, it, hay tên một hook, một hàm) thì động từ thêm -s. Chủ ngữ số nhiều thì không.",
        summary: "Chủ ngữ ngôi thứ ba số ít ở hiện tại đơn thì động từ thêm -s.",
        example: "The hook runs first. · The hooks run first.",
    },
    {
        id: "mistake-tense",
        section: "mistakes",
        title: "Mark the past",
        body: "Kể việc đã xảy ra, hay có mốc như yesterday, last week, thì đổi động từ sang quá khứ (crashed, fixed, went). Tiếng Việt chỉ thêm “đã”, tiếng Anh phải đổi dạng động từ.",
        summary: "Việc đã xảy ra thì động từ sang quá khứ: crashed, fixed, went.",
        example: "Yesterday it crashed. · Last week we went live.",
    },
    {
        id: "mistake-literal",
        section: "mistakes",
        title: "Don't translate word for word",
        body: "Dịch từng chữ từ tiếng Việt thường ra câu sai dù từng từ đều đúng. Nghĩ ý bằng một câu tiếng Anh đơn giản mà bạn đã biết, thay vì ghép chữ.",
        summary: "Đừng dịch từng chữ: nghĩ ý bằng một câu tiếng Anh đơn giản bạn đã biết.",
        example: "“Có nhiều vấn đề” → There are many problems (not: It has many problem).",
    },
    {
        id: "mistake-preposition",
        section: "mistakes",
        title: "Learn the preposition with its word",
        body: "Giới từ đi theo cụm, không đoán theo nghĩa tiếng Việt. Học giới từ cùng động từ hoặc danh từ nó đi với, và nhớ mốc giờ ngày tháng: at 9:00, on Monday, in May.",
        summary: "Giới từ đi theo cụm: học nó cùng động từ hoặc danh từ nó đi với.",
        example: "depend on · interested in · at 9:00, on Monday, in May",
    },
    {
        id: "mistake-word-order",
        section: "mistakes",
        title: "Keep the English word order",
        body: "Câu tiếng Anh theo thứ tự chủ ngữ, động từ, tân ngữ, và tính từ đứng trước danh từ. Trong câu hỏi, trợ động từ đứng trước chủ ngữ.",
        summary: "Tính từ đứng trước danh từ; câu hỏi đặt trợ động từ trước chủ ngữ.",
        example: "a slow test (not: a test slow) · Why did the build fail?",
    },

    // Writing and speaking
    {
        id: "write-direct",
        section: "writing",
        title: "Write straight in English",
        body: "Viết thẳng bằng tiếng Anh, câu ngắn cũng được. Đừng viết tiếng Việt rồi dịch: một câu ngắn mà đúng tốt hơn một câu dài mà sai.",
        summary: "Viết thẳng bằng tiếng Anh, câu ngắn cũng được.",
    },
    {
        id: "write-compare",
        section: "writing",
        title: "Compare, don't just read the fix",
        body: "So bản sửa với bản gốc của mình, đừng chỉ đọc bản sửa. Chỗ hai bản khác nhau chính là chỗ bạn cần học.",
        summary: "So bản sửa với bản gốc của mình, đừng chỉ đọc bản sửa.",
    },
    {
        id: "write-shadowing",
        section: "writing",
        title: "Shadow for 5–10 minutes",
        body: "Shadowing 5 đến 10 phút mỗi ngày: nghe một đoạn ngắn rồi nhắc lại ngay sau người nói, bắt chước cả nhịp và ngữ điệu.",
        summary: "Shadowing 5 đến 10 phút mỗi ngày: nhắc lại ngay sau người nói.",
    },
    {
        id: "write-debug-aloud",
        section: "writing",
        title: "Explain your debugging aloud",
        body: "Khi debug, giải thích to bằng tiếng Anh điều bạn đang thấy và đang thử. Chỗ nào vấp là chỗ còn thiếu từ, ghi lại vào sổ.",
        summary: "Khi debug, giải thích to bằng tiếng Anh: chỗ vấp là chỗ còn thiếu từ.",
        example: "The test fails because the mock returns an empty list.",
    },

    // 20 minutes a day
    {
        id: "routine-20min",
        section: "routine",
        title: "20 minutes a day",
        body: "10 phút đọc một bài thật, 5 phút ôn sổ từ, 5 phút viết 3 đến 5 câu về việc trong ngày rồi nhờ sửa. Đều mỗi ngày hơn là dồn một buổi dài.",
        summary: "Mỗi ngày: 10 phút đọc, 5 phút ôn sổ, 5 phút viết 3 đến 5 câu rồi nhờ sửa.",
    },
];

const TIP_BY_ID = new Map(TIPS.map((t) => [t.id, t]));

/** The tip with this id, or null for an unknown one (a stored note may name a tip a later version dropped). */
export function tipById(id: string | null | undefined): Tip | null {
    return (id != null ? TIP_BY_ID.get(id) : undefined) ?? null;
}

/** A section's tips, in catalogue order. */
export function tipsOfSection(section: TipSectionId): Tip[] {
    return TIPS.filter((t) => t.section === section);
}

export type MistakeKindEntry = {
    /** The kind id (pkg/study/kinds.go). */
    kind: string;
    /** The kind's name in English UI text (decision 3). The same labels are in kinds.go (kindLabels): a label changed here
     *  is changed there too. */
    label: string;
    /** The tip that explains the kind. */
    tipId: string;
    /** What the Tips table shows for a kind the person has no real slip of yet. */
    sampleWrong: string;
    sampleRight: string;
};

/** The seven kinds that have a tip and a row in the Tips table, in the order of the Go ids (`other` has neither). */
export const MISTAKE_KINDS: MistakeKindEntry[] = [
    {
        kind: "article",
        label: "Articles (a/the)",
        tipId: "mistake-article",
        sampleWrong: "I fixed bug in parser",
        sampleRight: "I fixed a bug in the parser",
    },
    {
        kind: "plural",
        label: "Plurals",
        tipId: "mistake-plural",
        sampleWrong: "two test fails",
        sampleRight: "two tests fail",
    },
    {
        kind: "third-s",
        label: "Third-person -s",
        tipId: "mistake-third-s",
        sampleWrong: "The hook run first",
        sampleRight: "The hook runs first",
    },
    {
        kind: "tense",
        label: "Tense",
        tipId: "mistake-tense",
        sampleWrong: "Yesterday it crash",
        sampleRight: "Yesterday it crashed",
    },
    {
        kind: "literal",
        label: "Word-for-word translation",
        tipId: "mistake-literal",
        sampleWrong: "It has many problem",
        sampleRight: "There are many problems",
    },
    {
        kind: "preposition",
        label: "Prepositions",
        tipId: "mistake-preposition",
        sampleWrong: "The build depends of the cache",
        sampleRight: "The build depends on the cache",
    },
    {
        kind: "word-order",
        label: "Word order",
        tipId: "mistake-word-order",
        sampleWrong: "Why the build did fail?",
        sampleRight: "Why did the build fail?",
    },
];

// the id with no tip; its label is Go's too (kindLabels)
const OTHER_KIND = "other";
const OTHER_LABEL = "Other";

const KIND_BY_ID = new Map(MISTAKE_KINDS.map((k) => [k.kind, k]));

/** A mistake kind's name for the screen: the label of a kind id (`other` included). Any other text comes back as it is, so
 *  an old note whose kind is free text, or a label wavesrv already wrote, still reads. */
export function mistakeLabel(kind: string): string {
    if (kind === OTHER_KIND) {
        return OTHER_LABEL;
    }
    return KIND_BY_ID.get(kind)?.label ?? kind;
}

/** The tip of a kind id; null for `other`, free text and anything unknown. */
export function tipForKind(kind: string | null | undefined): Tip | null {
    const entry = kind != null ? KIND_BY_ID.get(kind) : undefined;
    return entry != null ? tipById(entry.tipId) : null;
}

export type MistakeRow = {
    kind: string;
    label: string;
    tipId: string;
    /** How often the person made it in all, and in last week. 0 for a kind they have not made. */
    total: number;
    week: number;
    wrong: string;
    right: string;
    /** The wrong and right are the catalogue's sample, not the person's own (the table marks the row `example`). */
    sample: boolean;
};

function realExample(m: StudyMistakeCount | undefined): { wrong: string; right: string } | null {
    const wrong = m?.wrong?.trim() ?? "";
    const right = m?.right?.trim() ?? "";
    return wrong !== "" && right !== "" ? { wrong, right } : null;
}

/** The Tips tab's mistake table (decision 10): a row for each of the seven kinds with a tip, the most repeated first and the
 *  catalogue order among equals. A kind with a real example shows the person's own wrong and right, the others the sample.
 *  A kind this table has no row for (`other`, free text) is left out. */
export function mistakeTable(mistakes: StudyMistakeCount[] | null | undefined): MistakeRow[] {
    const counted = new Map<string, StudyMistakeCount>();
    for (const m of mistakes ?? []) {
        if (KIND_BY_ID.has(m.kind) && !counted.has(m.kind)) {
            counted.set(m.kind, m);
        }
    }
    const rows = MISTAKE_KINDS.map((k): MistakeRow => {
        const m = counted.get(k.kind);
        const own = realExample(m);
        return {
            kind: k.kind,
            label: k.label,
            tipId: k.tipId,
            total: m?.total ?? 0,
            week: m?.week ?? 0,
            wrong: own?.wrong ?? k.sampleWrong,
            right: own?.right ?? k.sampleRight,
            sample: own == null,
        };
    });
    // Array.prototype.sort is stable: equal totals stay in catalogue order
    return rows.sort((a, b) => b.total - a.total);
}

const DAY_MS = 86400000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// whole days since the epoch of a local YYYY-MM-DD (the date wavesrv stamps a day with); 0 for text that is not a date, so
// the day's tip is still some tip. Consecutive days alternate between even and odd, across a year's end too.
function dayNumber(date: string): number {
    const m = DATE.exec(date);
    return m == null ? 0 : Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

/** A kind has to be a pattern, not one slip, before the day's tip is about it. */
const PATTERN_WEEK = 2;

// the kind with a tip made most often last week (at least PATTERN_WEEK times); a tie goes to the larger total, then to the
// catalogue order
function weeklyPattern(mistakes: StudyMistakeCount[] | null | undefined): string | null {
    const order = (m: StudyMistakeCount) => MISTAKE_KINDS.findIndex((k) => k.kind === m.kind);
    const patterns = (mistakes ?? []).filter((m) => KIND_BY_ID.has(m.kind) && m.week >= PATTERN_WEEK);
    patterns.sort((a, b) => b.week - a.week || b.total - a.total || order(a) - order(b));
    return patterns[0]?.kind ?? null;
}

/** The tip of the day (decision 11). On an even day number it is the tip of the kind repeated most last week, when there is
 *  one; otherwise, and when no kind qualifies, the catalogue's tips in order by day number. Every other day does both, so
 *  the person's own slip comes up without hiding the rest of the catalogue for weeks. The same date and mistakes give the
 *  same tip all day. `date` is the local YYYY-MM-DD. */
export function dailyTip(date: string, mistakes: StudyMistakeCount[] | null | undefined): Tip {
    const day = dayNumber(date);
    if (day % 2 === 0) {
        const own = tipForKind(weeklyPattern(mistakes));
        if (own != null) {
            return own;
        }
    }
    // a date before 1970 has a negative day number: keep the index inside the catalogue
    return TIPS[((day % TIPS.length) + TIPS.length) % TIPS.length];
}
