import CouncilServicesEditor from '../components/CouncilServicesEditor';

// The council's marriage-registration services, shown above the list in the
// app's mikveh tab.
export default function MarriageServicesPage() {
  return (
    <CouncilServicesEditor
      field="marriageServices"
      heading="שירותי נישואין"
      intro="השירותים של מחלקת הנישואין במועצה הדתית — פתיחת תיק, מסמכים, הנחות, רבני חופה. כל שירות מוצג בראש טאב המקוואות באפליקציה, עם כפתורי התקשרות, מייל או קישור. אפשר לרשום כמה שורות בהסבר."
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
      ]}
      emptyText="עדיין לא הוגדרו שירותי נישואין — טאב המקוואות יציג רק את רשימת המקוואות."
    />
  );
}
