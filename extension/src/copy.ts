// All words shown to the person live here, one set per language, so they are easy to review for plain language.
// Rules: short sentences, everyday words, never "safe", never advice to accept or decline.
// Translations other than English are drafts until a native speaker has checked them: see docs/TRANSLATING.md.
import { resolveLanguage, type Language } from '../../backend/src/core/languages.ts';

export interface Copy {
  /** Headings for the five questions. */
  questions: Record<'collected' | 'use' | 'shared' | 'retention' | 'choices', string>;
  name: string;
  close: string;
  loadingTitle: string;
  loadingBox: string;
  loadingPages: string;
  loadingSlow: string;
  yourOptions: string;
  inShort: string;
  notClear: string;
  theyDontSay: string;
  notFound: string;
  whereItSays: string;
  notSaid: string;
  readOnlyMessage: string;
  readMessageAnd: (pages: number) => string;
  readLong: string;
  couldNotRead: string;
  sentTitle: string;
  sent: (choices: number, links: number) => string;
  footer: string;
  pickTitle: string;
  pasteTitle: string;
  pasteHelp: string;
  pasteButton: string;
  errorTitle: string;
  errorBody: string;
  /** The extension's description in the browser's extension list and store. */
  description: string;
  /** Tooltip on the toolbar button. */
  actionTitle: string;
}

const s = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const COPIES: Record<Language, Copy> = {
  en: {
    questions: { collected: 'What they take', use: 'What they do with it', shared: 'Who else gets it', retention: 'How long they keep it', choices: 'What you can choose' },
    name: 'AskJuni',
    close: 'Close',
    loadingTitle: 'Reading this for you',
    loadingBox: 'Reading this message…',
    loadingPages: 'Reading their pages…',
    loadingSlow: 'This can take up to a minute. You can keep using the page.',
    yourOptions: 'Your options here',
    inShort: 'In short',
    notClear: 'Not clear',
    theyDontSay: 'They don’t say.',
    notFound: 'We could not find this in what we read.',
    whereItSays: 'Where it says this',
    notSaid: 'Things they don’t tell you',
    readOnlyMessage: 'AskJuni read only this message, not their full pages.',
    readMessageAnd: (n) => `AskJuni read this message and ${n} of their ${s(n, 'page', 'pages')}.`,
    readLong: 'Some pages are long, so we read the parts that matter most.',
    couldNotRead: 'Could not open:',
    sentTitle: 'What was sent?',
    sent: (c, l) => `Only the words of this message, ${c} button ${s(c, 'name', 'names')} and ${l} ${s(l, 'link', 'links')}. Nothing you typed, no account details, and nothing else from the page.`,
    footer: 'This only explains what they wrote. You decide what to do.',
    pickTitle: 'Which one should I read?',
    pasteTitle: 'I could not find a message here',
    pasteHelp: 'Copy the words you want explained and paste them here.',
    pasteButton: 'Explain these words',
    errorTitle: 'Something went wrong',
    errorBody: 'I could not explain this one. Please try again in a moment.',
    description: 'Explain the consent notice in front of you, with quotes from the documents.',
    actionTitle: 'Explain this',
  },
  zh: {
    questions: { collected: '他们拿走什么', use: '他们用来做什么', shared: '还有谁会拿到', retention: '他们保存多久', choices: '你可以选择什么' },
    name: 'AskJuni',
    close: '关闭',
    loadingTitle: '正在为你阅读',
    loadingBox: '正在阅读这条消息…',
    loadingPages: '正在阅读他们的页面…',
    loadingSlow: '最多可能需要一分钟。你可以继续使用这个页面。',
    yourOptions: '你在这里的选项',
    inShort: '简单来说',
    notClear: '不清楚',
    theyDontSay: '他们没有说。',
    notFound: '我们在读过的内容里找不到这一点。',
    whereItSays: '原文在哪里',
    notSaid: '他们没有告诉你的事',
    readOnlyMessage: 'AskJuni 只读了这条消息，没有读他们的完整页面。',
    readMessageAnd: (n) => `AskJuni 读了这条消息和他们的 ${n} 个页面。`,
    readLong: '有些页面很长，所以我们读了最重要的部分。',
    couldNotRead: '无法打开：',
    sentTitle: '发送了什么？',
    sent: (c, l) => `只有这条消息的文字、${c} 个按钮名称和 ${l} 个链接。不包括你输入的内容、账户信息，也不包括页面上的其他内容。`,
    footer: '这里只解释他们写了什么。怎么做由你决定。',
    pickTitle: '我应该读哪一条？',
    pasteTitle: '我在这里没有找到消息',
    pasteHelp: '复制你想让我解释的文字，粘贴到这里。',
    pasteButton: '解释这些文字',
    errorTitle: '出了点问题',
    errorBody: '我没能解释这一条。请稍后再试。',
    description: '用文件里的原话，解释你眼前的同意通知。',
    actionTitle: '解释这个',
  },
  es: {
    questions: { collected: 'Qué toman', use: 'Qué hacen con ello', shared: 'Quién más lo recibe', retention: 'Cuánto tiempo lo guardan', choices: 'Qué puedes elegir' },
    name: 'AskJuni',
    close: 'Cerrar',
    loadingTitle: 'Leyendo esto por ti',
    loadingBox: 'Leyendo este mensaje…',
    loadingPages: 'Leyendo sus páginas…',
    loadingSlow: 'Puede tardar hasta un minuto. Puedes seguir usando la página.',
    yourOptions: 'Tus opciones aquí',
    inShort: 'En resumen',
    notClear: 'No está claro',
    theyDontSay: 'No lo dicen.',
    notFound: 'No pudimos encontrar esto en lo que leímos.',
    whereItSays: 'Dónde lo dice',
    notSaid: 'Lo que no te dicen',
    readOnlyMessage: 'AskJuni leyó solo este mensaje, no sus páginas completas.',
    readMessageAnd: (n) => `AskJuni leyó este mensaje y ${n} de sus páginas.`,
    readLong: 'Algunas páginas son largas, así que leímos las partes más importantes.',
    couldNotRead: 'No se pudo abrir:',
    sentTitle: '¿Qué se envió?',
    sent: (c, l) => `Solo las palabras de este mensaje, ${c} ${s(c, 'nombre de botón', 'nombres de botones')} y ${l} ${s(l, 'enlace', 'enlaces')}. Nada de lo que escribiste, ningún dato de tu cuenta y nada más de la página.`,
    footer: 'Esto solo explica lo que escribieron. Tú decides qué hacer.',
    pickTitle: '¿Cuál debo leer?',
    pasteTitle: 'No encontré ningún mensaje aquí',
    pasteHelp: 'Copia las palabras que quieres que te explique y pégalas aquí.',
    pasteButton: 'Explicar estas palabras',
    errorTitle: 'Algo salió mal',
    errorBody: 'No pude explicar esto. Inténtalo de nuevo en un momento.',
    description: 'Explica el aviso de consentimiento que tienes delante, con citas de los documentos.',
    actionTitle: 'Explicar esto',
  },
  de: {
    questions: { collected: 'Was sie nehmen', use: 'Was sie damit machen', shared: 'Wer es noch bekommt', retention: 'Wie lange sie es behalten', choices: 'Was du wählen kannst' },
    name: 'AskJuni',
    close: 'Schließen',
    loadingTitle: 'Ich lese das für dich',
    loadingBox: 'Lese diese Nachricht…',
    loadingPages: 'Lese ihre Seiten…',
    loadingSlow: 'Das kann bis zu einer Minute dauern. Du kannst die Seite weiter benutzen.',
    yourOptions: 'Deine Möglichkeiten hier',
    inShort: 'Kurz gesagt',
    notClear: 'Unklar',
    theyDontSay: 'Dazu sagen sie nichts.',
    notFound: 'Das haben wir in dem Gelesenen nicht gefunden.',
    whereItSays: 'Wo das steht',
    notSaid: 'Was sie dir nicht sagen',
    readOnlyMessage: 'AskJuni hat nur diese Nachricht gelesen, nicht ihre ganzen Seiten.',
    readMessageAnd: (n) => `AskJuni hat diese Nachricht und ${n} ihrer Seiten gelesen.`,
    readLong: 'Manche Seiten sind lang, deshalb haben wir die wichtigsten Teile gelesen.',
    couldNotRead: 'Konnte nicht öffnen:',
    sentTitle: 'Was wurde gesendet?',
    sent: (c, l) => `Nur der Text dieser Nachricht, ${c} ${s(c, 'Knopfname', 'Knopfnamen')} und ${l} ${s(l, 'Link', 'Links')}. Nichts, was du eingegeben hast, keine Kontodaten und sonst nichts von der Seite.`,
    footer: 'Das erklärt nur, was sie geschrieben haben. Du entscheidest, was du tust.',
    pickTitle: 'Welche soll ich lesen?',
    pasteTitle: 'Ich habe hier keine Nachricht gefunden',
    pasteHelp: 'Kopiere den Text, den ich erklären soll, und füge ihn hier ein.',
    pasteButton: 'Diesen Text erklären',
    errorTitle: 'Etwas ist schiefgelaufen',
    errorBody: 'Ich konnte das nicht erklären. Bitte versuch es gleich noch einmal.',
    description: 'Erklärt den Einwilligungshinweis vor dir, mit Zitaten aus den Dokumenten.',
    actionTitle: 'Das erklären',
  },
  fr: {
    questions: { collected: "Ce qu'ils prennent", use: "Ce qu'ils en font", shared: "Qui d'autre le reçoit", retention: 'Combien de temps ils le gardent', choices: 'Ce que vous pouvez choisir' },
    name: 'AskJuni',
    close: 'Fermer',
    loadingTitle: 'Je lis ceci pour vous',
    loadingBox: 'Lecture de ce message…',
    loadingPages: 'Lecture de leurs pages…',
    loadingSlow: "Cela peut prendre jusqu'à une minute. Vous pouvez continuer à utiliser la page.",
    yourOptions: 'Vos choix ici',
    inShort: 'En bref',
    notClear: 'Pas clair',
    theyDontSay: 'Ils ne le disent pas.',
    notFound: "Nous n'avons pas trouvé cela dans ce que nous avons lu.",
    whereItSays: "Où c'est écrit",
    notSaid: "Ce qu'ils ne vous disent pas",
    readOnlyMessage: "AskJuni n'a lu que ce message, pas leurs pages complètes.",
    readMessageAnd: (n) => `AskJuni a lu ce message et ${n} de leurs pages.`,
    readLong: 'Certaines pages sont longues, alors nous avons lu les parties les plus importantes.',
    couldNotRead: "Impossible d'ouvrir :",
    sentTitle: "Qu'est-ce qui a été envoyé ?",
    sent: (c, l) => `Seulement les mots de ce message, ${c} ${c <= 1 ? 'nom de bouton' : 'noms de boutons'} et ${l} ${l <= 1 ? 'lien' : 'liens'}. Rien de ce que vous avez tapé, aucune donnée de compte, et rien d'autre de la page.`,
    footer: "Ceci explique seulement ce qu'ils ont écrit. C'est vous qui décidez.",
    pickTitle: 'Lequel dois-je lire ?',
    pasteTitle: "Je n'ai trouvé aucun message ici",
    pasteHelp: 'Copiez les mots à expliquer et collez-les ici.',
    pasteButton: 'Expliquer ces mots',
    errorTitle: 'Un problème est survenu',
    errorBody: "Je n'ai pas pu expliquer celui-ci. Réessayez dans un moment.",
    description: "Explique l'avis de consentement devant vous, avec des citations des documents.",
    actionTitle: 'Expliquer ceci',
  },
  ja: {
    questions: { collected: '何を集めるか', use: '何に使うか', shared: 'ほかに誰が受け取るか', retention: 'どのくらい保存するか', choices: 'あなたが選べること' },
    name: 'AskJuni',
    close: '閉じる',
    loadingTitle: 'あなたの代わりに読んでいます',
    loadingBox: 'このメッセージを読んでいます…',
    loadingPages: '相手のページを読んでいます…',
    loadingSlow: '最大1分ほどかかることがあります。このページはそのまま使えます。',
    yourOptions: 'ここで選べること',
    inShort: 'ひとことで言うと',
    notClear: 'はっきりしない',
    theyDontSay: '書かれていません。',
    notFound: '読んだ中には見つかりませんでした。',
    whereItSays: '書かれている場所',
    notSaid: '教えてくれないこと',
    readOnlyMessage: 'AskJuniはこのメッセージだけを読みました。ページ全体は読んでいません。',
    readMessageAnd: (n) => `AskJuniはこのメッセージと、相手のページ${n}件を読みました。`,
    readLong: '長いページがあったため、特に大事な部分を読みました。',
    couldNotRead: '開けませんでした：',
    sentTitle: '何を送ったの？',
    sent: (c, l) => `送ったのは、このメッセージの文章、ボタン名${c}個、リンク${l}個だけです。あなたが入力した内容、アカウント情報、ページのほかの部分は送っていません。`,
    footer: 'これは書かれている内容を説明するだけです。どうするかはあなたが決めます。',
    pickTitle: 'どれを読みますか？',
    pasteTitle: 'ここではメッセージが見つかりませんでした',
    pasteHelp: '説明してほしい文章をコピーして、ここに貼り付けてください。',
    pasteButton: 'この文章を説明する',
    errorTitle: '問題が起きました',
    errorBody: 'これは説明できませんでした。少ししてからもう一度試してください。',
    description: '目の前の同意の通知を、文書からの引用つきで説明します。',
    actionTitle: 'これを説明',
  },
  hi: {
    questions: { collected: 'वे क्या लेते हैं', use: 'वे उसका क्या करते हैं', shared: 'और किसे मिलता है', retention: 'वे कितने समय तक रखते हैं', choices: 'आप क्या चुन सकते हैं' },
    name: 'AskJuni',
    close: 'बंद करें',
    loadingTitle: 'आपके लिए पढ़ रहे हैं',
    loadingBox: 'यह संदेश पढ़ रहे हैं…',
    loadingPages: 'उनके पेज पढ़ रहे हैं…',
    loadingSlow: 'इसमें एक मिनट तक लग सकता है। आप पेज का इस्तेमाल करते रह सकते हैं।',
    yourOptions: 'यहाँ आपके विकल्प',
    inShort: 'संक्षेप में',
    notClear: 'साफ़ नहीं',
    theyDontSay: 'वे यह नहीं बताते।',
    notFound: 'हमने जो पढ़ा, उसमें यह नहीं मिला।',
    whereItSays: 'यह कहाँ लिखा है',
    notSaid: 'जो बातें वे आपको नहीं बताते',
    readOnlyMessage: 'AskJuni ने सिर्फ़ यह संदेश पढ़ा, उनके पूरे पेज नहीं।',
    readMessageAnd: (n) => `AskJuni ने यह संदेश और उनके ${n} पेज पढ़े।`,
    readLong: 'कुछ पेज लंबे हैं, इसलिए हमने सबसे ज़रूरी हिस्से पढ़े।',
    couldNotRead: 'नहीं खुल सका:',
    sentTitle: 'क्या भेजा गया?',
    sent: (c, l) => `सिर्फ़ इस संदेश के शब्द, ${c} बटन के नाम और ${l} लिंक। आपने जो टाइप किया वह नहीं, कोई अकाउंट जानकारी नहीं, और पेज की कोई और चीज़ नहीं।`,
    footer: 'यह सिर्फ़ बताता है कि उन्होंने क्या लिखा है। क्या करना है, यह आप तय करते हैं।',
    pickTitle: 'मैं कौन सा पढ़ूँ?',
    pasteTitle: 'मुझे यहाँ कोई संदेश नहीं मिला',
    pasteHelp: 'जिन शब्दों को समझना है, उन्हें कॉपी करके यहाँ पेस्ट करें।',
    pasteButton: 'इन शब्दों को समझाएँ',
    errorTitle: 'कुछ गड़बड़ हो गई',
    errorBody: 'मैं इसे समझा नहीं पाया। कृपया थोड़ी देर में फिर कोशिश करें।',
    description: 'आपके सामने की सहमति सूचना को दस्तावेज़ों के उद्धरणों के साथ समझाता है।',
    actionTitle: 'इसे समझाएँ',
  },
  pt: {
    questions: { collected: 'O que eles pegam', use: 'O que fazem com isso', shared: 'Quem mais recebe', retention: 'Por quanto tempo guardam', choices: 'O que você pode escolher' },
    name: 'AskJuni',
    close: 'Fechar',
    loadingTitle: 'Lendo isto para você',
    loadingBox: 'Lendo esta mensagem…',
    loadingPages: 'Lendo as páginas deles…',
    loadingSlow: 'Isso pode levar até um minuto. Você pode continuar usando a página.',
    yourOptions: 'Suas opções aqui',
    inShort: 'Em resumo',
    notClear: 'Não está claro',
    theyDontSay: 'Eles não dizem.',
    notFound: 'Não encontramos isso no que lemos.',
    whereItSays: 'Onde diz isso',
    notSaid: 'O que eles não contam',
    readOnlyMessage: 'O AskJuni leu só esta mensagem, não as páginas completas.',
    readMessageAnd: (n) => `O AskJuni leu esta mensagem e ${n} das páginas deles.`,
    readLong: 'Algumas páginas são longas, então lemos as partes mais importantes.',
    couldNotRead: 'Não foi possível abrir:',
    sentTitle: 'O que foi enviado?',
    sent: (c, l) => `Só as palavras desta mensagem, ${c} ${s(c, 'nome de botão', 'nomes de botões')} e ${l} ${s(l, 'link', 'links')}. Nada do que você digitou, nenhum dado da sua conta e nada mais da página.`,
    footer: 'Isto só explica o que eles escreveram. Você decide o que fazer.',
    pickTitle: 'Qual devo ler?',
    pasteTitle: 'Não encontrei nenhuma mensagem aqui',
    pasteHelp: 'Copie as palavras que você quer que eu explique e cole aqui.',
    pasteButton: 'Explicar estas palavras',
    errorTitle: 'Algo deu errado',
    errorBody: 'Não consegui explicar isto. Tente de novo daqui a pouco.',
    description: 'Explica o aviso de consentimento à sua frente, com citações dos documentos.',
    actionTitle: 'Explicar isto',
  },
};

export function copyFor(language: unknown): Copy {
  return COPIES[resolveLanguage(language)];
}

/** English, for code that does not know the language yet. */
export const COPY = COPIES.en;
export const QUESTION_TITLE: Record<string, string> = COPIES.en.questions;
