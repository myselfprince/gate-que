import mongoose from 'mongoose';
import { MAX_OUTLINE_TITLE } from '../lib/course-outline.mjs';

const title = { type: String, required: true, maxlength: MAX_OUTLINE_TITLE };
const sourceId = { type: String, default: '', maxlength: 100 };
const topicSchema = new mongoose.Schema({ title, sourceId }, { _id: false });
const chapterSchema = new mongoose.Schema({ title, sourceId, topics: [topicSchema] }, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  subject: { type: String, required: true, maxlength: 200 },
  chapters: [chapterSchema],
  revision: { type: Number, required: true, min: 1 },
}, { timestamps: true });

export default mongoose.models.CourseOutline || mongoose.model('CourseOutline', schema);
