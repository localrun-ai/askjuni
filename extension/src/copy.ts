// All words shown to the person live here, so they are easy to review for plain language and to translate later.
// Rules: short sentences, everyday words, never "safe", never advice to accept or decline.

export const QUESTION_TITLE: Record<string, string> = {
  collected: 'What they take',
  use: 'What they do with it',
  shared: 'Who else gets it',
  retention: 'How long they keep it',
  choices: 'What you can choose',
};

export const COPY = {
  name: 'AskJuni',
  close: 'Close',
  loadingTitle: 'Reading this for you',
  loadingBox: 'Reading this message…',
  loadingPages: 'Reading their pages…',
  loadingSlow: 'This can take a minute or two. You can keep using the page.',
  yourOptions: 'Your options here',
  inShort: 'In short',
  notClear: 'Not clear',
  theyDontSay: 'They don’t say.',
  notFound: 'We could not find this in what we read.',
  whereItSays: 'Where it says this',
  notSaid: 'Things they don’t tell you',
  readOnlyMessage: 'AskJuni read only this message, not their full pages.',
  readMessageAnd: (n: number) => `AskJuni read this message and ${n} of their page${n === 1 ? '' : 's'}.`,
  readLong: 'Some pages are long, so we read the parts that matter most.',
  couldNotRead: 'Could not open:',
  sentTitle: 'What was sent?',
  sent: (choices: number, links: number) =>
    `Only the words of this message, ${choices} button name${choices === 1 ? '' : 's'} and ${links} link${links === 1 ? '' : 's'}. Nothing you typed, no account details, and nothing else from the page.`,
  footer: 'This only explains what they wrote. You decide what to do.',
  pickTitle: 'Which one should I read?',
  pasteTitle: 'I could not find a message here',
  pasteHelp: 'Copy the words you want explained and paste them here.',
  pasteButton: 'Explain these words',
  errorTitle: 'Something went wrong',
  errorBody: 'I could not explain this one. Please try again in a moment.',
} as const;
