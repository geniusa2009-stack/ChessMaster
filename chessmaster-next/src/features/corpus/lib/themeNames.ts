import type { Locale } from "@/i18n/locales";

const EN: Record<string, string> = { attackingF2F7: "Attack on f2 or f7", mateIn1: "Mate in 1", mateIn2: "Mate in 2", mateIn3: "Mate in 3", mateIn4: "Mate in 4", mateIn5: "Mate in 5 or more", xRayAttack: "X-ray attack", enPassant: "En passant", superGM: "Super GM game", masterVsMaster: "Master vs master", oneMove: "One move", short: "Two moves", long: "Three moves", veryLong: "Four moves or more", morphysMate: "Morphy's mate", pillsburysMate: "Pillsbury's mate", equality: "Equalise", advantage: "Win an advantage", crushing: "Decisive advantage", collinearMove: "Move along the line" };
const AR: Record<string, string> = {
  advancedPawn: "بيدق متقدم", advantage: "كسب أفضلية", anastasiaMate: "مات أنستازيا", arabianMate: "المات العربي", attackingF2F7: "هجوم على f2 أو f7", attraction: "جذب", backRankMate: "مات الصف الأخير", balestraMate: "مات باليسترا",
  bishopEndgame: "نهاية فيلة", blindSwineMate: "مات الرخين على الصف السابع", bodenMate: "مات بودن", capturingDefender: "أخذ المدافع", castling: "تبييت", clearance: "إخلاء", collinearMove: "حركة على الخط نفسه", cornerMate: "مات الزاوية",
  crushing: "أفضلية حاسمة", defensiveMove: "نقلة دفاعية", deflection: "صرف المدافع", discoveredAttack: "هجوم مكشوف", discoveredCheck: "كش مكشوف", doubleBishopMate: "مات الفيلين", doubleCheck: "كش مزدوج", dovetailMate: "مات ذيل الحمامة",
  enPassant: "الأخذ بالمرور", endgame: "نهاية المباراة", epauletteMate: "مات الكتفين", equality: "تحقيق التعادل", exposedKing: "ملك مكشوف", fork: "شوكة", hangingPiece: "قطعة بلا حماية", hookMate: "مات الخطاف",
  interference: "اعتراض", intermezzo: "نقلة بينية", killBoxMate: "مات الصندوق", kingsideAttack: "هجوم على جناح الملك", knightEndgame: "نهاية أحصنة", long: "ثلاث نقلات", master: "مباراة أستاذ", masterVsMaster: "أستاذ ضد أستاذ",
  mate: "كش ملك", mateIn1: "مات في 1", mateIn2: "مات في 2", mateIn3: "مات في 3", mateIn4: "مات في 4", mateIn5: "مات في 5 أو أكثر", middlegame: "وسط المباراة", morphysMate: "مات مورفي",
  oneMove: "نقلة واحدة", opening: "افتتاح", operaMate: "مات الأوبرا", pawnEndgame: "نهاية بيادق", pillsburysMate: "مات بيلسبري", pin: "تثبيت", promotion: "ترقية", queenEndgame: "نهاية وزراء",
  queenRookEndgame: "نهاية وزير ورخ", queensideAttack: "هجوم على جناح الوزير", quietMove: "نقلة هادئة", rookEndgame: "نهاية رخاخ", sacrifice: "تضحية", short: "نقلتان", skewer: "سيخ", smotheredMate: "المات المخنوق",
  superGM: "مباراة نخبة الأساتذة", swallowstailMate: "مات ذيل السنونو", trappedPiece: "قطعة محاصرة", triangleMate: "مات المثلث", underPromotion: "ترقية لغير الوزير", veryLong: "أربع نقلات أو أكثر", vukovicMate: "مات فوكوفيتش", xRayAttack: "هجوم خلف القطعة", zugzwang: "زوغزوانغ",
};
export function themeName(theme: string, locale: Locale): string {
  if (locale === "ar" && AR[theme]) return AR[theme];
  if (EN[theme]) return EN[theme];
  const s = theme.replace(/([A-Z])/g, " $1").toLowerCase();
  return s[0].toUpperCase() + s.slice(1);
}
export const openingName = (tag: string) => tag.replace(/_/g, " ");
