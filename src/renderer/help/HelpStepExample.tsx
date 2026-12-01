import type {HelpArticle} from '../../shared/help-content'
import './help-step-example.css'

export function HelpStepExample({step}: {step: HelpArticle['steps'][number]}) {
  const {code, table} = step
  return <>
    {code && <pre className="help-example-code"><code>{code}</code></pre>}
    {table && <table className="help-example-table" aria-label={step.title}>
      <thead><tr>{table.headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
      <tbody>{table.rows.map(([label, value]) => <tr key={label}>
        <td>{label}</td><td>{value}</td>
      </tr>)}</tbody>
    </table>}
  </>
}
