import { Fragment, type ReactNode } from "react";
import privacy from "./legal/privacy.json";
import rules from "./legal/rules.json";
import terms from "./legal/terms.json";

// Each text is a list of [kind, label, text]: kind is h1, h2, p or li; label is a paragraph's leading bold words.
type Para = [kind: string, label: string, text: string];

/** Plain text with [text](https://…) links. */
function Text({ text }: { text: string }) {
  return text.split(/(\[[^\]]+\]\(https:\/\/[^)\s]+\))/).map((part, j) => {
    const m = part.match(/^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/);
    return m ? (
      <a key={j} href={m[2]} target="_blank" rel="noopener noreferrer">
        {m[1]}
      </a>
    ) : (
      <Fragment key={j}>{part}</Fragment>
    );
  });
}

function LegalText({ paras }: { paras: Para[] }) {
  const out: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = () => {
    if (list.length) out.push(<ul key={`ul${out.length}`}>{list}</ul>);
    list = [];
  };
  paras.forEach(([kind, label, text], i) => {
    const body = (
      <>
        {label && <strong>{label} </strong>}
        <Text text={text} />
      </>
    );
    if (kind === "li") return void list.push(<li key={i}>{body}</li>);
    flush();
    if (kind === "h1") out.push(<h1 key={i}>{text}</h1>);
    else if (kind === "h2") out.push(<h2 key={i}>{text}</h2>);
    else out.push(<p key={i}>{body}</p>);
  });
  flush();
  return <article className="card legal">{out}</article>;
}

export const Rules = () => <LegalText paras={rules as Para[]} />;
export const Terms = () => <LegalText paras={terms as Para[]} />;
export const Privacy = () => <LegalText paras={privacy as Para[]} />;
