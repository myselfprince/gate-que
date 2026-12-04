import TopicQuestions from './TopicQuestions';
import QuestionLinkView from '@/components/QuestionLinkView';

export const metadata = {
  title: 'Topic-wise PYQs | G4Gate',
  description: 'Browse and download Discrete Maths and Computer Networks GATE PYQs by chapter, subtopic and year.',
};

export default function TopicwisePage() {
  return <QuestionLinkView view="topic"><TopicQuestions /></QuestionLinkView>;
}
