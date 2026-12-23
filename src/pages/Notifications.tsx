import { Link } from 'react-router-dom';
import { usePos } from '../App';

export default function Notifications() {
  const { pos } = usePos();
  return <div className="stack">{!pos.notifications.length && <div className="card empty">Tidak ada notifikasi.</div>}
    {pos.notifications.map((n, i) => <Link to={n.link} className="card pad notice" key={i}><i className={n.kind} /><div><b>{n.title}</b><div className="muted">{n.body}</div></div></Link>)}</div>;
}
