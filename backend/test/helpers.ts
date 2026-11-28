/** A model reply that answers all five questions with "not-addressed". */
export const NONE = ['collected', 'use', 'shared', 'retention', 'choices'].map((question) => ({ question, status: 'not-addressed', answer: '', citations: [] }));
