import mongoose from 'mongoose';

const SubjectQuestionIndexSchema = new mongoose.Schema({
  _id: String,
  version: Number,
  revision: String,
  chapterRevisions: mongoose.Schema.Types.Mixed,
  entries: { type: [{ _id: false, chapter: String, position: Number }], default: [] },
  total: Number,
  countedAt: Date,
}, { versionKey: false });

export default mongoose.models.SubjectQuestionIndex || mongoose.model('SubjectQuestionIndex', SubjectQuestionIndexSchema);
