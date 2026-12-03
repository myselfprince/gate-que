import dbConnect from './mongodb.js';
import CourseOutline from '../models/CourseOutline.js';
import { mergeCourseOutline, outlineCounts } from './course-outline.mjs';

export class CourseOutlineConflict extends Error {}

export async function listCourseOutlines() {
  await dbConnect();
  const rows = await CourseOutline.aggregate([{ $project: {
    _id: 0, subject: 1, counts: {
      chapters: { $size: '$chapters' },
      topics: { $sum: { $map: { input: '$chapters', as: 'chapter', in: { $size: '$$chapter.topics' } } } },
    },
  } }]);
  return rows.sort((a, b) => a.subject.localeCompare(b.subject, 'en', { numeric: true }));
}

export async function readCourseOutline(subject) {
  await dbConnect();
  const saved = await CourseOutline.findById(subject).lean();
  return saved ? { subject: saved.subject, chapters: saved.chapters, counts: outlineCounts(saved.chapters) } : null;
}

export async function saveCourseOutline(subject, incoming) {
  await dbConnect();
  for (let attempt = 0; attempt < 5; attempt++) {
    const saved = await CourseOutline.findById(subject).lean();
    const { chapters, changes, counts } = mergeCourseOutline(saved?.chapters || [], incoming);
    if (!changes.length) return { status: 'unchanged', subject, chapters, changes, counts };
    if (!saved) {
      try {
        await CourseOutline.create({ _id: subject, subject, chapters, revision: 1 });
        return { status: 'created', subject, chapters, changes, counts };
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    } else {
      // A single document update makes the chapter and topic changes atomic.
      const update = await CourseOutline.updateOne({ _id: subject, revision: saved.revision },
        { $set: { chapters }, $inc: { revision: 1 } }, { runValidators: true });
      if (update.matchedCount === 1) return { status: 'updated', subject, chapters, changes, counts };
    }
  }
  throw new CourseOutlineConflict('Another import is updating this subject. Please try again.');
}
