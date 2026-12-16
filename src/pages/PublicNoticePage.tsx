import { useSearchParams } from 'react-router-dom';
import NoticeBuilder from '../notice/NoticeBuilder';

/** The notice generator for anyone, without signing in. The app opens it with
 *  `?draft=<id>` to get the finished notice back. */
export default function PublicNoticePage() {
  const [params] = useSearchParams();
  const draft = params.get('draft') ?? '';
  return (
    <div className="min-h-screen bg-slate-50">
      <NoticeBuilder cityId="" cityName="" logoUrl={null} council={false}
        draftId={/^[A-Za-z0-9]{20,40}$/.test(draft) ? draft : undefined} />
    </div>
  );
}
