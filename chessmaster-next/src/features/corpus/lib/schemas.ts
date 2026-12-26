import { z } from "zod";
import { THEMES } from "@/features/corpus/lib/themes";

const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
const ref = z.coerce.number().int().min(100_000_000).max(2_147_483_647);
const tag = z.string().regex(/^[A-Za-z0-9_'.,:&()-]{2,120}$/);
export const nextSchema = z.object({
  mode: z.enum(["training", "daily", "review", "timed3", "timed5", "streak"]),
  band: z.enum(["easy", "medium", "hard", "expert"]).optional(),
  min: z.number().int().min(300).max(3400).optional(), max: z.number().int().min(300).max(3400).optional(),
  theme: z.enum(THEMES).optional(), opening: tag.optional(), runId: z.string().uuid().optional(), ref: ref.optional(),
});
export const attemptSchema = z.object({ ref, playerMoves: z.array(uci).min(1).max(20) });
export const refSchema = z.object({ ref });
export const historySchema = z.object({ before: z.coerce.number().int().positive().optional(), outcome: z.enum(["success", "fail"]).optional() });
export const runSchema = z.object({ kind: z.enum(["timed3", "timed5", "streak"]) });
export const evalSchema = z.object({ fen: z.string().min(15).max(100) });
export const evalAnswerSchema = z.object({ id: z.number().int().positive(), guess: z.enum(["white_winning", "white_better", "equal", "black_better", "black_winning"]) });
export const openingSearchSchema = z.object({ q: z.string().trim().max(60).optional(), eco: z.string().regex(/^[A-Ea-e]\d{0,2}$/).optional(), after: z.coerce.number().int().min(0).default(0) });
export const treeSchema = z.object({ moves: z.string().max(400).regex(/^([a-h][1-8][a-h][1-8][qrbn]?( |$))*$/).default("") });
export const gameSearchSchema = openingSearchSchema.extend({ fen: z.string().max(100).optional() });
export const idSchema = z.object({ id: z.coerce.number().int().positive() });
export const emptySchema = z.object({}).passthrough();
