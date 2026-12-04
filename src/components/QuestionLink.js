import styles from './QuestionLink.module.css';

export default function QuestionLink({ href, label, children }) {
  return <a className={styles.link} href={href} target="_blank" rel="noopener"
    aria-label={`Open ${label} in a new tab`} title="Open in a new tab">
    {children ?? 'Question link'} <span aria-hidden="true">↗</span>
  </a>;
}
