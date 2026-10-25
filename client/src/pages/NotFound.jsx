import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { homeFor, useAuth } from '../context/AuthContext.jsx';
import { useDocumentTitle } from '../lib/hooks.js';
import { Empty } from '../components/ui.jsx';

export default function NotFound() {
  useDocumentTitle('Page not found');
  const { user } = useAuth();
  return (
    <div className="card">
      <Empty
        icon={Compass}
        title="We couldn’t find that page"
        action={
          <Link to={homeFor(user)} className="btn primary">
            Go to your dashboard
          </Link>
        }
      >
        The link may be old, or the page may have moved.
      </Empty>
    </div>
  );
}
