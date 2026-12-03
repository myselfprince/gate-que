import mongoose from 'mongoose';

const SubjectQuestionIndexSchema = new mongoose.Schema({
  _id: String,
  version: Number,
  revision: String,
  chapterRevisions: mongoose.Schema.Types.Mixed,
  entries: { type: [{ _id: false, chapter: String, position: Number, year: String }], default: [] },
  total: Number,
  countedAt: Date,
}, { versionKey: false });

const existingModel = mongoose.models.SubjectQuestionIndex;
export default existingModel?.schema.path('entries').schema.path('year')
  ? existingModel
  : mongoose.model('SubjectQuestionIndex', SubjectQuestionIndexSchema, undefined, { overwriteModels: true });
