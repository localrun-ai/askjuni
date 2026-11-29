import { resolveLanguage, type Language } from './languages.ts';
import type { QuestionId, Scope } from './types.ts';

// Fixed phrases, one set per language. The model never decides how reassuring to sound, and nothing here says
// "safe" in any language. Translations other than English are drafts until a native speaker has checked them:
// see docs/TRANSLATING.md. The trust sentences (cleanResult and the "not found" lines) matter most.

export interface Words {
  /** Added to the summary only when every question is answered with a checked quote and nothing is open. */
  cleanResult: string;
  excerptNote: string;
  /** Plain names for the five questions, used inside the sentences below. */
  question: Record<QuestionId, string>;
  scope: Record<Scope, string>;
  /** What ends a sentence before the next one starts: ". " in most languages, "。" in Chinese and Japanese. */
  stop: string;
  pageOffers: (choices: string[]) => string;
  notFoundInParts: string;
  notFoundInPartsAbout: (q: string) => string;
  theyDoNotSay: (q: string) => string;
  couldNotCheck: (q: string) => string;
  readBelow: string;
  /** Words that would reassure. A summary that uses one is replaced by a neutral sentence. */
  reassurance: RegExp;
}

/** Whole words for languages written with spaces between words. */
const wholeWords = (words: string[]) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.join('|')})(?![\\p{L}\\p{M}])`, 'iu');
/** Plain matching for languages written without spaces (Chinese, Japanese) or with joined letters (Hindi). */
const anywhere = (words: string[]) => new RegExp(words.join('|'), 'u');

export const WORDS: Record<Language, Words> = {
  en: {
    cleanResult: 'We did not find anything odd, anything that contradicts itself, or any question left unanswered in what we read.',
    excerptNote: 'Some pages were long, so we read the parts that matter most.',
    question: { collected: 'what they take', use: 'what they do with it', shared: 'who else gets it', retention: 'how long they keep it', choices: 'what you can choose' },
    scope: { 'notice-only': 'From this notice only', 'notice-and-policies': 'From this notice and the linked policies' },
    stop: '. ',
    pageOffers: (c) => `The page offers: ${c.join('; ') || 'no labelled choices'}.`,
    notFoundInParts: 'We did not find this in the parts we read.',
    notFoundInPartsAbout: (q) => `We did not find this in the parts we read: ${q}.`,
    theyDoNotSay: (q) => `They do not say: ${q}.`,
    couldNotCheck: (q) => `We could not check this against their words: ${q}.`,
    readBelow: 'Read the findings and the open questions below.',
    reassurance: wholeWords(['safe', 'safely', 'harmless', 'nothing to worry', 'no risk', 'risk-free', 'trustworthy', 'fine to accept']),
  },
  zh: {
    cleanResult: '在我们读过的内容里，没有发现奇怪的地方、自相矛盾的地方，也没有没回答的问题。',
    excerptNote: '有些页面很长，所以我们读了最重要的部分。',
    question: { collected: '他们拿走什么信息', use: '他们用这些信息做什么', shared: '还有谁会拿到', retention: '他们保存多久', choices: '你可以选择什么' },
    scope: { 'notice-only': '仅根据这条通知', 'notice-and-policies': '根据这条通知和链接的政策' },
    stop: '。',
    pageOffers: (c) => `页面提供的选项：${c.join('、') || '没有标明的选项'}。`,
    notFoundInParts: '我们在读过的部分里没有找到这一点。',
    notFoundInPartsAbout: (q) => `我们在读过的部分里没有找到：${q}。`,
    theyDoNotSay: (q) => `他们没有说明：${q}。`,
    couldNotCheck: (q) => `我们无法用他们的原话核对：${q}。`,
    readBelow: '请看下面的回答和还没有答案的问题。',
    reassurance: anywhere(['安全的', '很安全', '是安全', '无害', '没有风险', '无风险', '不用担心', '无需担心', '不必担心', '值得信赖', '可以信赖', '可信赖', '放心']),
  },
  es: {
    cleanResult: 'En lo que leímos no encontramos nada raro, nada que se contradiga ni ninguna pregunta sin respuesta.',
    excerptNote: 'Algunas páginas eran largas, así que leímos las partes más importantes.',
    question: { collected: 'qué datos toman', use: 'qué hacen con ellos', shared: 'quién más los recibe', retention: 'cuánto tiempo los guardan', choices: 'qué puedes elegir' },
    scope: { 'notice-only': 'Solo a partir de este aviso', 'notice-and-policies': 'A partir de este aviso y las políticas enlazadas' },
    stop: '. ',
    pageOffers: (c) => `La página ofrece: ${c.join('; ') || 'ninguna opción con nombre'}.`,
    notFoundInParts: 'No encontramos esto en las partes que leímos.',
    notFoundInPartsAbout: (q) => `No encontramos esto en las partes que leímos: ${q}.`,
    theyDoNotSay: (q) => `No lo dicen: ${q}.`,
    couldNotCheck: (q) => `No pudimos comprobar esto con sus propias palabras: ${q}.`,
    readBelow: 'Lee abajo las respuestas y las preguntas abiertas.',
    reassurance: wholeWords(['segur[oa]s?', 'inofensiv[oa]s?', 'sin riesgos?', 'nada de qu[eé] preocuparse', 'no hay de qu[eé] preocuparse', 'nada que temer', 'confiables?', 'de confianza', 'puedes aceptar', 'puede aceptar']),
  },
  de: {
    cleanResult: 'In dem, was wir gelesen haben, haben wir nichts Ungewöhnliches, keinen Widerspruch und keine offene Frage gefunden.',
    excerptNote: 'Einige Seiten waren lang, deshalb haben wir die wichtigsten Teile gelesen.',
    question: { collected: 'welche Daten sie nehmen', use: 'was sie damit machen', shared: 'wer sie noch bekommt', retention: 'wie lange sie sie behalten', choices: 'was du wählen kannst' },
    scope: { 'notice-only': 'Nur aus diesem Hinweis', 'notice-and-policies': 'Aus diesem Hinweis und den verlinkten Richtlinien' },
    stop: '. ',
    pageOffers: (c) => `Die Seite bietet: ${c.join('; ') || 'keine benannten Auswahlmöglichkeiten'}.`,
    notFoundInParts: 'Das haben wir in den gelesenen Teilen nicht gefunden.',
    notFoundInPartsAbout: (q) => `Das haben wir in den gelesenen Teilen nicht gefunden: ${q}.`,
    theyDoNotSay: (q) => `Dazu sagen sie nichts: ${q}.`,
    couldNotCheck: (q) => `Das konnten wir nicht mit ihren eigenen Worten prüfen: ${q}.`,
    readBelow: 'Lies unten die Antworten und die offenen Fragen.',
    reassurance: wholeWords(['sicher(e[nrsm]?)?', 'unbedenklich(e[nrsm]?)?', 'harmlos(e[nrsm]?)?', 'ohne risiko', 'kein risiko', 'keine sorgen?', 'nichts zu befürchten', 'vertrauenswürdig(e[nrsm]?)?', 'bedenkenlos']),
  },
  fr: {
    cleanResult: "Dans ce que nous avons lu, nous n'avons rien trouvé de bizarre, rien qui se contredise, ni aucune question restée sans réponse.",
    excerptNote: 'Certaines pages étaient longues, alors nous avons lu les parties les plus importantes.',
    question: { collected: "ce qu'ils prennent", use: "ce qu'ils en font", shared: "qui d'autre les reçoit", retention: 'combien de temps ils les gardent', choices: 'ce que vous pouvez choisir' },
    scope: { 'notice-only': "D'après cet avis seulement", 'notice-and-policies': "D'après cet avis et les politiques en lien" },
    stop: '. ',
    pageOffers: (c) => `La page propose : ${c.join(' ; ') || 'aucun choix nommé'}.`,
    notFoundInParts: "Nous n'avons pas trouvé cela dans les parties que nous avons lues.",
    notFoundInPartsAbout: (q) => `Nous n'avons pas trouvé cela dans les parties que nous avons lues : ${q}.`,
    theyDoNotSay: (q) => `Ils ne le disent pas : ${q}.`,
    couldNotCheck: (q) => `Nous n'avons pas pu vérifier cela avec leurs propres mots : ${q}.`,
    readBelow: 'Lisez les réponses et les questions ouvertes ci-dessous.',
    reassurance: wholeWords(['sûr(e|s|es)?', 'sans danger', 'sans risques?', 'inoffensi(f|fs|ve|ves)', 'rien à craindre', "pas d['’]inquiétude", 'aucune inquiétude', "rien d['’]inquiétant", "pas de quoi s['’]inquiéter", 'dignes? de confiance', 'fiables?', 'vous pouvez accepter', 'tu peux accepter']),
  },
  ja: {
    cleanResult: '読んだ内容の中に、おかしな点、矛盾している点、答えのない疑問は見つかりませんでした。',
    excerptNote: '長いページがあったため、特に大事な部分を読みました。',
    question: { collected: '何を集めるか', use: 'それを何に使うか', shared: 'ほかに誰が受け取るか', retention: 'どのくらい保存するか', choices: 'あなたが選べること' },
    scope: { 'notice-only': 'この通知だけから', 'notice-and-policies': 'この通知とリンク先のポリシーから' },
    stop: '。',
    pageOffers: (c) => `このページの選択肢：${c.join('、') || '名前のある選択肢はありません'}。`,
    notFoundInParts: '読んだ部分には書かれていませんでした。',
    notFoundInPartsAbout: (q) => `読んだ部分には書かれていませんでした：${q}。`,
    theyDoNotSay: (q) => `書かれていません：${q}。`,
    couldNotCheck: (q) => `相手の文章で確認できませんでした：${q}。`,
    readBelow: '下の答えと、まだ答えのない疑問を読んでください。',
    reassurance: anywhere(['安全です', '安全な', '安全だ', '安心', '無害', 'リスクはありません', 'リスクがない', 'リスクなし', '心配ありません', '心配いりません', '心配する必要はありません', '信頼できる', '大丈夫']),
  },
  hi: {
    cleanResult: 'हमने जो पढ़ा, उसमें हमें कुछ अजीब नहीं मिला, कोई बात अपनी ही बात के उलट नहीं मिली, और कोई सवाल बिना जवाब के नहीं मिला।',
    excerptNote: 'कुछ पेज लंबे थे, इसलिए हमने सबसे ज़रूरी हिस्से पढ़े।',
    question: { collected: 'वे क्या जानकारी लेते हैं', use: 'वे उसका क्या करते हैं', shared: 'और किसे मिलती है', retention: 'वे उसे कितने समय तक रखते हैं', choices: 'आप क्या चुन सकते हैं' },
    scope: { 'notice-only': 'सिर्फ़ इस सूचना से', 'notice-and-policies': 'इस सूचना और लिंक की गई नीतियों से' },
    stop: '। ',
    pageOffers: (c) => `पेज पर ये विकल्प हैं: ${c.join('; ') || 'कोई नाम वाला विकल्प नहीं'}।`,
    notFoundInParts: 'हमें यह पढ़े गए हिस्सों में नहीं मिला।',
    notFoundInPartsAbout: (q) => `हमें यह पढ़े गए हिस्सों में नहीं मिला: ${q}।`,
    theyDoNotSay: (q) => `वे यह नहीं बताते: ${q}।`,
    couldNotCheck: (q) => `हम इसे उनके अपने शब्दों से जाँच नहीं पाए: ${q}।`,
    readBelow: 'नीचे जवाब और खुले सवाल पढ़ें।',
    reassurance: anywhere(['सुरक्षित', 'हानिरहित', 'कोई जोखिम नहीं', 'जोखिम नहीं', 'चिंता की कोई बात नहीं', 'चिंता न करें', 'भरोसेमंद', 'विश्वसनीय']),
  },
  pt: {
    cleanResult: 'No que lemos, não encontramos nada estranho, nada que se contradiga e nenhuma pergunta sem resposta.',
    excerptNote: 'Algumas páginas eram longas, então lemos as partes mais importantes.',
    question: { collected: 'quais dados eles pegam', use: 'o que fazem com eles', shared: 'quem mais recebe', retention: 'por quanto tempo guardam', choices: 'o que você pode escolher' },
    scope: { 'notice-only': 'Apenas a partir deste aviso', 'notice-and-policies': 'A partir deste aviso e das políticas vinculadas' },
    stop: '. ',
    pageOffers: (c) => `A página oferece: ${c.join('; ') || 'nenhuma opção com nome'}.`,
    notFoundInParts: 'Não encontramos isso nas partes que lemos.',
    notFoundInPartsAbout: (q) => `Não encontramos isso nas partes que lemos: ${q}.`,
    theyDoNotSay: (q) => `Eles não dizem: ${q}.`,
    couldNotCheck: (q) => `Não conseguimos conferir isso com as palavras deles: ${q}.`,
    readBelow: 'Leia abaixo as respostas e as perguntas em aberto.',
    reassurance: wholeWords(['segur[oa]s?', 'inofensiv[oa]s?', 'sem riscos?', 'nada com que se preocupar', 'não há com que se preocupar', 'nada a temer', 'confiáve(l|is)', 'de confiança', 'pode aceitar']),
  },
};

export function wordsFor(language: unknown): Words {
  return WORDS[resolveLanguage(language)];
}

/** True when a summary would reassure, checked in its own language and in English (models sometimes mix them). */
export function soundsReassuring(text: string, language: unknown): boolean {
  return wordsFor(language).reassurance.test(text) || WORDS.en.reassurance.test(text);
}

// English names kept for existing callers and tests.
export const CLEAN_RESULT = WORDS.en.cleanResult;
export const EXCERPT_NOTE = WORDS.en.excerptNote;
export const QUESTION_PLAIN: Record<string, string> = WORDS.en.question;
export const BANNED_REASSURANCE = WORDS.en.reassurance;
export function scopeLabel(scope: Scope, language: unknown = 'en'): string {
  return wordsFor(language).scope[scope];
}
