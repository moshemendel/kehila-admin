import CouncilServicesEditor from '../components/CouncilServicesEditor';

// The council's marriage-registration services, shown in the app's marriage
// section.
export default function MarriageServicesPage() {
  return (
    <CouncilServicesEditor
      field="marriageServices"
      heading="שירותי נישואין"
      intro="השירותים של מחלקת הנישואין במועצה הדתית — פתיחת תיק, מסמכים, הנחות, רבני חופה. כל שירות מוצג במדור ״נישואין״ באפליקציה, עם כפתורי התקשרות, מייל או קישור. אפשר לרשום כמה שורות בהסבר."
      kinds={[
        { key: 'register', label: 'רישום / פתיחת תיק' },
        { key: 'info',     label: 'מידע' },
        { key: 'other',    label: 'אחר' },
      ]}
      suggestions={[
        { kind: 'register', title: 'רישום נישואין' },
        { kind: 'info',     title: 'שלבי התהליך והמסמכים' },
        { kind: 'info',     title: 'הנחה באגרה' },
        { kind: 'info',     title: 'רבני חופה וקידושין' },
        { kind: 'info',     title: 'הדרכת כלות' },
        { kind: 'info',     title: 'הדרכת חתנים' },
      ]}
      emptyText="עדיין לא הוגדרו שירותי נישואין — מדור ״נישואין״ באפליקציה יופיע ריק."
    />
  );
}
