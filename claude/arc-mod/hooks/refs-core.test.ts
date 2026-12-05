import { describe, expect, it } from "vitest";
import { boardShapesContext, MAX_REFS, MAX_SHAPE_BOARDS, promptBoardIds, promptRefs, refsContext } from "./refs-core";

describe("promptRefs", () => {
    it("reads a kind:id address, tab: as agent:", () => {
        expect(promptRefs("xem council:0c28170c368b5ab0 rồi tab:8e33269b")).toEqual([
            { kind: "council", id: "0c28170c368b5ab0" },
            { kind: "agent", id: "8e33269b" },
        ]);
    });

    it("reads a hex id after a word that says what it is", () => {
        expect(promptRefs("đọc agent 5065BD8C và làm tiếp")).toEqual([{ kind: "agent", id: "5065bd8c" }]);
        expect(promptRefs("đọc hội đồng 0c28170c368b5ab0")).toEqual([{ kind: "council", id: "0c28170c368b5ab0" }]);
        expect(promptRefs("phiên 4b199176 hôm qua")).toEqual([{ kind: "session", id: "4b199176" }]);
    });

    it("leaves the kind to wsh read when the prompt names two, or says chat", () => {
        expect(promptRefs("đọc run/agent 700db496 rồi sửa")).toEqual([{ kind: null, id: "700db496" }]);
        expect(promptRefs("chat 5065bd8c nói gì")).toEqual([{ kind: null, id: "5065bd8c" }]);
    });

    it("takes a whole uuid alone, but never a bare hash, which is as likely a commit", () => {
        expect(promptRefs("run fed0d00e-a6df-496d-923e-778d8d58749a")).toEqual([
            { kind: "run", id: "fed0d00e-a6df-496d-923e-778d8d58749a" },
        ]);
        expect(promptRefs("xem fed0d00e-a6df-496d-923e-778d8d58749a")).toEqual([
            { kind: null, id: "fed0d00e-a6df-496d-923e-778d8d58749a" },
        ]);
        expect(promptRefs("commit 615a57bd4 đã lên main")).toEqual([]);
        expect(promptRefs("revert 615a57bd4")).toEqual([]);
    });

    it("is not fooled by a path, a word or a short hex", () => {
        expect(promptRefs("mở src/run:12345678/x và agentx 12345678")).toEqual([]);
        expect(promptRefs("agent abc123")).toEqual([]);
        expect(promptRefs("the agent is running")).toEqual([]);
    });

    it("names each id once, keeping a kind a later mention gives, and at most MAX_REFS", () => {
        expect(
            promptRefs("8e33269b-aaaa-bbbb-cccc-111122223333 là agent 8e33269b-aaaa-bbbb-cccc-111122223333")
        ).toEqual([{ kind: "agent", id: "8e33269b-aaaa-bbbb-cccc-111122223333" }]);
        const many = Array.from({ length: 8 }, (_, i) => `run:${String(i).repeat(8)}`).join(" ");
        expect(promptRefs(many)).toHaveLength(MAX_REFS);
    });

    it("reads @<id> as an id to look up, at the start or inside the prompt", () => {
        expect(promptRefs("@5186f93c44bfd00f có visualize ko")).toEqual([{ kind: null, id: "5186f93c44bfd00f" }]);
        expect(promptRefs("so sánh @5186F93C với council 0c28170c")).toEqual([
            { kind: null, id: "5186f93c" },
            { kind: "council", id: "0c28170c" },
        ]);
    });

    it("leaves an @ that is a file, an email or shorter than a tab id", () => {
        expect(promptRefs("@src/abcdef12.ts")).toEqual([]);
        expect(promptRefs("mail me@deadbeef12.io")).toEqual([]);
        expect(promptRefs("@abc123")).toEqual([]);
        expect(promptRefs("pkg@deadbeef12")).toEqual([]);
    });
});

describe("refsContext", () => {
    it("is null for a prompt that names no id", () => {
        expect(refsContext("sửa lỗi này đi")).toBeNull();
    });

    it("names the ids and wsh read, and says reading sends nothing", () => {
        const line = refsContext("đọc run/agent 700db496 và council:0c28170c368b5ab0 rồi chốt");
        expect(line).toContain("`700db496`, `council:0c28170c368b5ab0`");
        expect(line).toContain("wsh read <id>");
        expect(line).toContain("Reading sends nothing");
    });

    it("sends a board to wsh board draw by its id, never to wsh read", () => {
        const line = refsContext("board:3f2a1b9c tách khung 4 thành 3 ô") ?? "";
        expect(line).toContain("`board:3f2a1b9c`");
        expect(line).toContain("wsh board draw --board board:<id>");
        expect(line).not.toContain("wsh read");
    });

    it("gives a board and another id a line each", () => {
        const lines = (refsContext("vẽ board:3f2a1b9c theo agent:700db496") ?? "").split("\n");
        expect(lines).toHaveLength(2);
        expect(lines[0]).toContain("`agent:700db496`");
        expect(lines[0]).not.toContain("board:3f2a1b9c");
        expect(lines[1]).toContain("`board:3f2a1b9c`");
    });
});

describe("agents on another machine", () => {
    it("reads <machine>:<tab> as a peer agent, not a digest or a kind", () => {
        expect(promptRefs("đọc desktop-nnrea7h:c45fdaf9 rồi tóm tắt")).toEqual([
            { kind: "peer", id: "desktop-nnrea7h:c45fdaf9" },
        ]);
        expect(promptRefs("Đọc DESKTOP-NNREA7H:C45FDAF9.")).toEqual([{ kind: "peer", id: "desktop-nnrea7h:c45fdaf9" }]);
        expect(promptRefs("sha256:0c28170c368b5ab0 và commit:615a57bd4")).toEqual([]);
        expect(promptRefs("agent:5065bd8c")).toEqual([{ kind: "agent", id: "5065bd8c" }]);
        expect(promptRefs("cổng localhost:5174 và 12:34567890")).toEqual([]);
    });

    it("sends a peer agent to wsh agents read, never to wsh read", () => {
        const ctx = refsContext("đọc desktop-nnrea7h:c45fdaf9 và run:fed0d00e") ?? "";
        const [read, peer] = ctx.split("\n");
        expect(read).toContain("`run:fed0d00e`");
        expect(read).not.toContain("desktop");
        expect(peer).toContain("`desktop-nnrea7h:c45fdaf9`");
        expect(peer).toContain("wsh agents read <machine>:<tab>");
    });
});

describe("board shapes", () => {
    it("names the boards a prompt carries, two at most", () => {
        expect(promptBoardIds("xem thử board:4e0f9655 và run:0c28170c")).toEqual(["4e0f9655"]);
        expect(promptBoardIds("board:aaaa1111 board:bbbb2222 board:cccc3333")).toHaveLength(MAX_SHAPE_BOARDS);
        expect(promptBoardIds("không có board nào")).toEqual([]);
    });

    it("carries the list and the link format, or nothing for an empty list", () => {
        const line = boardShapesContext("4e0f9655", "rect0001 23/10 M4\n");
        expect(line).toContain("board:4e0f9655");
        expect(line).toContain("[the words](#shape-<id>)");
        expect(line?.endsWith("rect0001 23/10 M4")).toBe(true);
        expect(boardShapesContext("4e0f9655", "  \n")).toBeNull();
    });
});
