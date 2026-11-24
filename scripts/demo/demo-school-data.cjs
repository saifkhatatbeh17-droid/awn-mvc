// Data for the demo school: Jordanian names, the national curriculum's grades 1-12 and weekly plans.
// Every name is invented from common first and family names; no record describes a real person.
"use strict";

const domain = "alofuq-school.jo";

// [Arabic, Latin] for usernames and emails.
const maleNames = [["محمد", "mohammad"], ["أحمد", "ahmad"], ["عمر", "omar"], ["يوسف", "yousef"], ["خالد", "khaled"], ["عبدالله", "abdullah"], ["إبراهيم", "ibrahim"], ["حمزة", "hamzeh"],
  ["زيد", "zaid"], ["ليث", "laith"], ["مالك", "malek"], ["عمّار", "ammar"], ["معاذ", "moath"], ["أنس", "anas"], ["بلال", "bilal"], ["طارق", "tareq"], ["يزن", "yazan"], ["كرم", "karam"],
  ["فارس", "fares"], ["قيس", "qais"], ["راكان", "rakan"], ["هاشم", "hashem"], ["سامر", "samer"], ["وسيم", "waseem"], ["باسل", "basel"], ["مهند", "mohannad"], ["نزار", "nizar"],
  ["عدي", "odai"], ["تامر", "tamer"], ["سليمان", "suleiman"], ["مصطفى", "mustafa"], ["علي", "ali"], ["حسن", "hasan"], ["رامي", "rami"], ["جمال", "jamal"], ["ماجد", "majed"]];
const femaleNames = [["سارة", "sara"], ["ليان", "layan"], ["جنى", "jana"], ["رهف", "rahaf"], ["تالا", "tala"], ["لين", "leen"], ["ميار", "mayar"], ["دانة", "dana"], ["هيا", "haya"],
  ["رغد", "raghad"], ["شهد", "shahad"], ["نور", "noor"], ["سلمى", "salma"], ["ريم", "reem"], ["لانا", "lana"], ["يارا", "yara"], ["جود", "joud"], ["ملك", "malak"], ["حلا", "hala"],
  ["آية", "aya"], ["بيان", "bayan"], ["رزان", "razan"], ["دينا", "dina"], ["هبة", "hiba"], ["رنا", "rana"], ["علا", "ola"], ["منى", "mona"], ["سمر", "samar"], ["عبير", "abeer"],
  ["إسراء", "israa"], ["أسيل", "aseel"], ["لمى", "lama"], ["غدير", "ghadeer"], ["نسرين", "nisreen"], ["فرح", "farah"], ["مرام", "maram"]];
const families = [["العمري", "alomari"], ["الزعبي", "alzoubi"], ["المومني", "almomani"], ["الشرع", "alshara"], ["الحوراني", "alhourani"], ["الطراونة", "altarawneh"],
  ["المجالي", "almajali"], ["العبادي", "alabbadi"], ["النسور", "alnsour"], ["الخصاونة", "alkhasawneh"], ["بني هاني", "banihani"], ["الرواشدة", "alrawashdeh"],
  ["الحياري", "alhyari"], ["القضاة", "alqudah"], ["الصمادي", "alsmadi"], ["الربابعة", "alrababah"], ["العتوم", "alotoom"], ["الشديفات", "alshdaifat"], ["الزيود", "alzyoud"],
  ["الفاعوري", "alfaouri"], ["المعايطة", "almaaytah"], ["الحباشنة", "alhabashneh"], ["الدويري", "aldwairi"], ["البطاينة", "albataineh"], ["الغرايبة", "algharaibeh"],
  ["العزام", "alazzam"], ["الجراح", "aljarrah"], ["عبيدات", "obeidat"], ["الكساسبة", "alkasasbeh"], ["الحمايدة", "alhmaideh"], ["السرحان", "alsarhan"], ["الطويسي", "altuwaisi"],
  ["الضمور", "aldmour"], ["أبو زيد", "abuzaid"], ["الكيلاني", "alkilani"], ["حداد", "haddad"], ["النعيمات", "alnuaimat"], ["الشوابكة", "alshawabkeh"], ["الرفاعي", "alrifai"], ["الهنداوي", "alhindawi"]];

const grades = [
  ["G01", "الأول", "LOW"], ["G02", "الثاني", "LOW"], ["G03", "الثالث", "LOW"], ["G04", "الرابع", "LOW"],
  ["G05", "الخامس", "UP"], ["G06", "السادس", "UP"], ["G07", "السابع", "UP"], ["G08", "الثامن", "UP"], ["G09", "التاسع", "UP"], ["G10", "العاشر", "UP"],
  ["G11", "الحادي عشر", "SEC"], ["G12", "الثاني عشر (التوجيهي)", "SEC"]];
const stages = [["LOW", "المرحلة الأساسية الدنيا"], ["UP", "المرحلة الأساسية العليا"], ["SEC", "المرحلة الثانوية"]];

// [code, name, teacher specialization]
const subjects = [["ARB", "اللغة العربية", "لغة عربية وآدابها"], ["ENG", "اللغة الإنجليزية", "لغة إنجليزية وآدابها"], ["MATH", "الرياضيات", "رياضيات"],
  ["SCI", "العلوم", "علوم عامة"], ["ISL", "التربية الإسلامية", "شريعة"], ["SOC", "الدراسات الاجتماعية", "تاريخ وجغرافيا"], ["PHY", "الفيزياء", "فيزياء"],
  ["CHEM", "الكيمياء", "كيمياء"], ["BIO", "الأحياء", "علوم حياتية"], ["EARTH", "علوم الأرض والبيئة", "جيولوجيا"], ["HIST", "تاريخ الأردن", "تاريخ"],
  ["GEO", "الجغرافيا", "جغرافيا"], ["CS", "الحاسوب", "علم الحاسوب"], ["VOC", "التربية المهنية", "تربية مهنية"], ["ART", "التربية الفنية", "فنون تشكيلية"],
  ["PE", "التربية الرياضية", "تربية رياضية"]];

// Weekly periods per grade band. Secondary streams share the grade's plan, which is the larger of the two.
const plans = {
  low: { ARB: 8, ENG: 5, MATH: 5, SCI: 3, ISL: 4, SOC: 2, ART: 2, PE: 2, CS: 1 },
  mid: { ARB: 6, ENG: 5, MATH: 5, SCI: 4, ISL: 3, SOC: 3, ART: 1, PE: 2, CS: 2, VOC: 1 },
  upper: { ARB: 5, ENG: 5, MATH: 5, SCI: 4, ISL: 3, SOC: 3, PE: 2, CS: 2, VOC: 1, ART: 1 },
  ninth: { ARB: 5, ENG: 5, MATH: 5, PHY: 2, CHEM: 2, BIO: 2, EARTH: 1, ISL: 3, SOC: 3, CS: 2, PE: 1 },
  science: { ARB: 4, ENG: 4, ISL: 3, HIST: 2, MATH: 6, PHY: 4, CHEM: 3, BIO: 3, CS: 2 },
  literary: { ARB: 6, ENG: 4, ISL: 4, HIST: 3, GEO: 4, MATH: 3, CS: 2 },
};
function planOf(gradeCode, stream) {
  const n = Number(gradeCode.slice(1));
  if (n <= 3) return plans.low;
  if (n <= 6) return plans.mid;
  if (n <= 8) return plans.upper;
  if (n <= 10) return plans.ninth;
  return stream === "literary" ? plans.literary : plans.science;
}
function gradePlan(gradeCode) {
  const n = Number(gradeCode.slice(1));
  if (n < 11) return planOf(gradeCode);
  const merged = { ...plans.literary };
  for (const [s, p] of Object.entries(plans.science)) merged[s] = Math.max(merged[s] || 0, p);
  return merged;
}
// [code suffix, name suffix, stream]
function sectionsOf(gradeCode) {
  const n = Number(gradeCode.slice(1));
  if (n <= 6) return [["A", "أ"], ["B", "ب"], ["C", "ج"]];
  if (n <= 10) return [["A", "أ"], ["B", "ب"]];
  return [["S1", "علمي أ", "science"], ["S2", "علمي ب", "science"], ["L", "أدبي", "literary"]];
}

module.exports = { domain, maleNames, femaleNames, families, grades, stages, subjects, planOf, gradePlan, sectionsOf };
