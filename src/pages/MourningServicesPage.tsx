import CouncilServicesEditor from '../components/CouncilServicesEditor';

// The services the religious council offers the bereaved, shown at the top of
// the app's mourning tab.
export default function MourningServicesPage() {
  return (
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
  );
}
