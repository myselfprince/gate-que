import { isDeepStrictEqual } from 'node:util';
import mongoose from 'mongoose';
import dbConnect from './mongodb.js';
import { questionPaperReference } from './paper-reference.mjs';
import { SubjectRevisionError } from './subject-questions-server';
import { applyTopicEvents } from './topic-placements.mjs';

const cachedJournals = new Map();
let collectionPromise;

function journalCollection() {
  collectionPromise ||= (async () => {
    await dbConnect();
    const collection = mongoose.connection.db.collection('topicquestionhistory');
    await collection.createIndexes([
      { key: { subject: 1, sequence: -1 }, unique: true },
      { key: { at: -1, subject: 1, sequence: -1 } },
    ]);
    return collection;
  })().catch(error => { collectionPromise = undefined; throw error; });
  return collectionPromise;
}

export async function readTopicJournal(subject) {
  const collection = await journalCollection();
  const latest = await collection.findOne({ subject }, { sort: { sequence: -1 }, projection: { sequence: 1 } });
  const sequence = latest?.sequence || 0;
  const cached = cachedJournals.get(subject);
  if (cached?.sequence === sequence) return cached;
  const base = cached?.sequence < sequence ? cached : undefined;
  const events = await collection.find({ subject, sequence: { $gt: base?.sequence || 0, $lte: sequence } }).sort({ sequence: 1 }).toArray();
  const journal = applyTopicEvents(events, base);
  if ((cachedJournals.get(subject)?.sequence ?? -1) <= sequence) cachedJournals.set(subject, journal);
  return journal;
}

export async function appendTopicEvent(subject, previousSequence, event, session) {
  const collection = await journalCollection();
  const sequence = previousSequence + 1;
  try {
    // A single append commits the changes and their audit record together, including on standalone MongoDB.
    await collection.insertOne({ _id: JSON.stringify([subject, sequence]), subject, sequence, at: new Date(), ...event }, { session });
  } catch (error) {
    if (error.code === 11000) throw new SubjectRevisionError();
    throw error;
  }
}

export function topicQuestionChange(question, placements, fields = {}) {
  const reference = questionPaperReference(question);
  const diff = Object.fromEntries(Object.entries(fields).flatMap(([key, after]) => {
    const before = question[key] ?? null;
    return isDeepStrictEqual(before, after) ? [] : [[key, { before, after }]];
  }));
  return {
    id: question.topicQuestionId, questionId: question.id,
    excerpt: question.text?.replace(/\s+/g, ' ').trim().slice(0, 200) || '[Diagram or code question]',
    reference: {
      year: String(reference?.year || question.year || ''), examPaper: reference?.examPaper || question.examPaper || 'CS',
      setNum: String(reference?.setNum || question.setNum || ''),
      number: reference?.number || reference?.gateOverflowNumber || '',
    },
    ...(placements !== question.placements && { placements: { before: question.placements, after: placements } }),
    ...(Object.keys(diff).length > 0 && { fields: diff }),
  };
}

export async function topicHistoryCursor(subject, before) {
  const collection = await journalCollection();
  const filter = subject ? { subject, ...(before && { sequence: { $lt: before } }) } : {};
  return collection.find(filter, { projection: { _id: 0 } }).sort(subject ? { sequence: -1 } : { at: -1, subject: 1, sequence: -1 });
}
