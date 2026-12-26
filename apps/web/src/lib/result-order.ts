export type Row = {
    id: string;
    title: string;
    targetLevel: number;
    descriptors: Record<"1" | "2" | "3" | "4", string>;
};
export type Demand = {
    mentions: number;
    sample: number;
    share: number | null;
};
export type Mode = "gap" | "market";
export type OrderedRow = Row & {
    current: number;
    gap: number;
    demand: Demand | null;
};
const ru = (a: string, b: string) => a.localeCompare(b, "ru");
const valid = (d: Demand | null | undefined): d is Demand => !!d && d.sample >= 20 && d.share !== null && d.mentions >= 0 && d.mentions <= d.sample;
const freq = (d: Demand | null) => d ? d.mentions / d.sample : -1;
export function orderRows(rows: Row[], levels: Record<string, number>, market: Record<string, Demand> | null, mode: Mode): OrderedRow[] {
    const out = rows.map(r => {
        const current = levels[r.id] ?? 0;
        const demand = market?.[r.id];
        return { ...r, current, gap: Math.max(0, r.targetLevel - current), demand: valid(demand) ? demand : null };
    });
    return out.sort((a, b) => {
        const group = Number(a.gap === 0) - Number(b.gap === 0);
        const frequency = mode === "market" ? freq(b.demand) - freq(a.demand) : 0;
        return group || frequency || b.gap - a.gap || ru(a.title, b.title);
    });
}
