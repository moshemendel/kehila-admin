import { Link, useParams } from 'react-router-dom';
import { BookOpen, FileText } from 'lucide-react';
import ShivaApproval from '../components/ShivaApproval';
import CouncilServicesEditor from '../components/CouncilServicesEditor';

// The services the religious council offers the bereaved, shown at the top of
// the app's mourning tab.
export default function MourningServicesPage() {
  const { cityId } = useParams<{ cityId: string }>();
  return (
    <>
    <div className="px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8 flex flex-wrap gap-2" dir="rtl">
      <Link to="notice" className="inline-flex items-center gap-2 bg-[#1B3A6B] text-white rounded-xl px-4 py-2 text-sm font-bold">
        <FileText size={16} />הפקת מודעת אבל
      </Link>
      <Link to="booklet" className="inline-flex items-center gap-2 bg-[#1B3A6B] text-white rounded-xl px-4 py-2 text-sm font-bold">
        <BookOpen size={16} />הפקת חוברת אזכרה
      </Link>
    </div>
    {cityId && <ShivaApproval key={cityId} cityId={cityId} />}
    <CouncilServicesEditor
      field="mourningServices"
      heading="שירותי אבלות"
      intro={'השירותים שהמועצה הדתית מציעה למשפחות האבלות — רישום נפטר בבית העלמין, גמ"ח אבלים ועוד. כל שירות מוצג בראש מדור האבלות באפליקציה עם כפתורי התקשרות, מייל או טופס. בתי העלמין עצמם מנוהלים בעמוד "בתי עלמין".'}
      kinds={[
        { key: 'register', label: 'רישום נפטר / טופס' },
        { key: 'gemach',   label: 'גמ"ח אבלים' },
        { key: 'info',     label: 'מידע' },
        { key: 'other',    label: 'אחר' },
      ]}
      suggestions={[
        { kind: 'register', title: 'רישום נפטר בבית העלמין' },
        { kind: 'gemach',   title: 'גמ"ח אבלים' },
      ]}
      emptyText="עדיין לא הוגדרו שירותים — המדור באפליקציה יציג רק את המחשבון, אותיות נשמה ובתי העלמין."
    />
    </>
  );
}
