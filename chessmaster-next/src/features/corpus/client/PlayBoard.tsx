"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Board } from "@/features/chess/components/Board";
import { ChessGame } from "@/features/chess/lib/chessCompat";
import { useT } from "@/i18n/I18nProvider";

const NONE: string[] = [];
// Click-to-move board with legal targets and a promotion choice (underpromotion matters in real puzzles).
export function PlayBoard({ fen, onMove, disabled, flipped, marks }: { fen: string; onMove: (uci: string) => void; disabled?: boolean; flipped?: boolean; marks?: string[] }) {
  const t = useT();
  const [sel, setSel] = useState<string | null>(null);
  const [promo, setPromo] = useState<string | null>(null);
  const game = useMemo(() => new ChessGame(fen), [fen]);
  useEffect(() => { setSel(null); setPromo(null); }, [fen, disabled]);
  const targets = useMemo(() => (sel ? game.verboseMoves(sel).map((m) => m.to) : NONE), [game, sel]);
  const onSquare = useCallback((sq: string) => {
    if (disabled) return;
    setPromo(null);
    if (sel && sel !== sq) {
      const legal = game.verboseMoves(sel).filter((m) => m.to === sq);
      if (legal.length) { if (legal.some((m) => m.promotion)) setPromo(sel + sq); else { setSel(null); onMove(sel + sq); } return; }
    }
    const p = game.get(sq);
    setSel(sel !== sq && p && p.color === game.turn() ? sq : null);
  }, [disabled, game, onMove, sel]);
  return (
    <div className="board-wrap">
      <Board fen={fen} selected={sel} legalTargets={targets} onSquare={onSquare} flipped={flipped} marks={marks} />
      {promo && (
        <div role="group" aria-label={t("cx.promote")} style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
          <span>{t("cx.promote")}</span>
          {(["q", "r", "b", "n"] as const).map((p) => <button key={p} className="cm-btn cx-alt" onClick={() => { const m = promo + p; setPromo(null); setSel(null); onMove(m); }}>{t(`cx.p.${p}`)}</button>)}
        </div>
      )}
    </div>
  );
}
