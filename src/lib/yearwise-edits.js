import mongoose from 'mongoose';
import dbConnect from './mongodb.js';
import { applyYearwiseQuestionEdit, archiveQuestionKey } from './question-sync.mjs';

export function yearwiseEditsCollection() {
  return mongoose.connection.db.collection('yearwisequestionedits');
}

export async function readYearwiseEdits(slugs) {
  await dbConnect();
  const rows = await yearwiseEditsCollection().find({ slug: { $in: slugs } }).sort({ _id: 1 }).toArray();
  return new Map(rows.map(row => [row._id, row]));
}

export function applyYearwiseEdits(paper, edits) {
  return { ...paper, questions: paper.questions.map(question =>
    applyYearwiseQuestionEdit(paper, question, edits.get(archiveQuestionKey(paper.slug, question.number))?.fields)) };
}
