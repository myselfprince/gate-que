import SubjectQuestions from './SubjectQuestions';
import QuestionLinkView from '@/components/QuestionLinkView';

export const metadata = {
  title: 'All Questions by Subject | G4Gate',
  description: 'Browse unique GATE questions across chapters and export custom question ranges.',
};

export default function SubjectQuestionsPage() {
  return <QuestionLinkView view="subject"><SubjectQuestions /></QuestionLinkView>;
}
