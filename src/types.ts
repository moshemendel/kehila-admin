import type { CityPermissions } from './utils/cityPermissions';
import type { ZmanimSettings } from './utils/zmanim';
import type { PlotShape } from './utils/graveLocator';

export type GemachCategory =
  | 'clothing' | 'baby' | 'medical' | 'food' | 'books'
  | 'wedding' | 'household' | 'tools' | 'other';

export interface Gemach {
  id: string;
  cityId: string;
  /** Which of the tenant's areas this gemach is in. Mirrors the same field on
   *  business/Synagogue/Mikveh/Cemetery. */
  areaId?: string;
  name: string;
  category: GemachCategory;
  description?: string;
  neighborhood?: string;
  contactName?: string;
  phone?: string;
  hours?: string;
  isActive: boolean;
  createdAt: any;
  createdBy?: string; // the original submitter — can edit/delete their own gemach
}

export interface PendingGemach {
  id: string;
  cityId: string;
  name: string;
  category: GemachCategory;
  description?: string;
  neighborhood?: string;
  contactName: string;
  phone: string;
  hours?: string;
  submittedBy?: string;
  submittedByName?: string;
  submittedAt: any;
  status: 'pending' | 'approved' | 'rejected';
}

/**
 * A role key. Deliberately not a union here: the authoritative list lives in the
 * app repo (src/utils/roleCatalogue.json, which owns firestore.rules with it)
 * and reaches this console at runtime via config/roles — see
 * utils/roleCatalogue.ts. A union in this file could only ever be a second copy,
 * and the second copy is what went stale and locked content_admin out.
 */
export type UserRole = string;

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  cityId: string;
  // The city this account actually administers (for manager roles) — separate from
  // cityId, which is just a personal "what city am I browsing" preference in the
  // mobile app that anyone (including managers) can freely switch without affecting
  // their admin scope here in the dashboard.
  homeCityId?: string;
  role: UserRole;
  roles?: UserRole[];
  // A fictitious account kept for development and testing. Shown only to
  // super_admin/dev (under the dev-team tab); every city's own admins see
  // a list without it.
  isTestAccount?: boolean;
  // The per-object assignments for the tier-3 roles, one array each. Admin-
  // written (the rules forbid self-edits and creates cannot seed them), and
  // membership is the grant. A mashgiach's businesses are a separate array from
  // a shop owner's because one account can be both, over different shops.
  managedSynagogueIds?: string[];   // gabbai
  managedRestaurantIds?: string[];  // business_manager
  managedMikvehIds?: string[];      // mikveh_attendant
  supervisedBusinessIds?: string[]; // mashgiach
  // שו"ת: the rabbi on the city's list this account answers as (halacha_rabbi),
  // and on קהילה's national team (any role; set only by a super admin).
  halachaRabbiIds?: string[];
  kehilaRabbiId?: string;
}

export interface NusachOption {
  key: string;
  label: string;
}

/** Mirrors MourningServiceKind / MourningService in the app's types. */
export type MourningServiceKind = 'register' | 'gemach' | 'info' | 'other';

export interface MourningService {
  id: string;
  kind: MourningServiceKind;
  title: string;
  description?: string;
  phone?: string;
  email?: string;
  /** https registration form or page. */
  url?: string;
}

/** A rabbi who checks stains. Mirrors TaharaRabbi in the app. */
export interface TaharaRabbi {
  id: string;
  name: string;
  phone?: string;
  role?: string;
  /** When the rabbi takes questions (the halacha list). */
  hours?: string;
  synagogue?: string;
  address?: string;
  neighborhood?: string;
  latitude?: number;
  longitude?: number;
}

export interface City {
  id: string;
  name: string;
  country: string;
  timezone: string;
  latitude: number;
  longitude: number;
  elevation?: number; // meters above sea level — used for daily mountain-angle terrain scan
  nusachOptions?: NusachOption[];
  neighborhoods?: string[];
  /**
   * Which parts of the app this city runs. Mirrors src/utils/modules.ts in the
   * mobile app: absent means live, so the document records only exceptions.
   */
  modules?: CityModules;
  /** Extra rights this city gives its roles; see utils/cityPermissions. */
  permissions?: CityPermissions;
  /** Not live yet: left out of the mobile app's city lists for everyone but
   *  this city's staff and super admins. Mirrors City.hidden in the app.
   *  New cities start hidden; absent = live. */
  hidden?: boolean;
  /** The zmanim method the city publishes by. Mirrors City.zmanimSettings in
   *  the app; absent = אור החיים. */
  zmanimSettings?: ZmanimSettings;
  /** A line shown under the city's zmanim. Mirrors City.zmanimNote. */
  zmanimNote?: string;
  /** Council services for the bereaved, shown in the app's mourning tab.
   *  Mirrors City.mourningServices in the app. */
  mourningServices?: MourningService[];
  /** The app's daily 08:00 notification: false = off, absent = on. Mirrors
   *  City.dailyReminder in the app. */
  dailyReminder?: boolean;
  /** The council's cover for the memorial booklet (src/booklet). */
  bookletCoverUrl?: string;
  /** Council-approved prayer texts by part and nusach; mirrors the app's. */
  mourningLiturgy?: Record<string, Partial<Record<'ashkenaz' | 'sefard' | 'edot', string[]>>>;
  /** Council marriage-registration services, shown in the app's marriage section.
   *  Mirrors City.marriageServices in the app. No console editor yet — set by script. */
  marriageServices?: MourningService[];
  /** Shown behind a button at the top of the app's mikveh tab. */
  taharaRabbis?: TaharaRabbi[];
  /** Rabbis who answer questions of halacha: the app's "ask a rabbi" button. */
  halachaRabbis?: TaharaRabbi[];
  /** Religious council emblem (https image) — the app's home screen and the
   *  headers of its section lists. */
  religiousCouncilLogoUrl?: string;
  /** Logo frame on the home header: 'disc' (white circle, the default) or 'none' (shown as is). */
  religiousCouncilLogoFrame?: 'disc' | 'none';
  /** Logo size multiplier, 0.6-1.3; absent = 1. */
  religiousCouncilLogoScale?: number;
  /** Home header colour '#RRGGBB' (white text needs contrast >= 4.5); absent = the default blue. */
  headerColor?: string;
  /** Which zmanim residents see (keys of ZMANIM_CATALOG); absent = the usual set. */
  zmanimShown?: string[];
}

/**
 * A city can hold a section back or not offer it at all, and those are
 * different things — 'soon' keeps the entry point visible with an explanation,
 * 'off' removes it from the tabs, the shortcuts, the More screen and search.
 * Absent means live.
 */
// Deliberately a plain string, not a union restated from the app.
//
// The app owns the list — a module is a screen, and only its source can say
// which exist — and publishes it to config/modules, which the console renders
// from. A union here would be a second copy that drifts, and the console would
// then offer switches writing keys the app ignores: saved successfully, doing
// nothing, with nothing to say so.
export type ModuleKey = string;

export type ModuleState = 'live' | 'soon' | 'off';

export type CityModules = Partial<Record<ModuleKey, ModuleState>>;

export type NusachType = string[];

export type ZmanimAnchor = 'netz' | 'shkia' | 'tzeit' | 'chatzot' | 'plagHamincha' | 'plagHaminchaMga' | 'plagHaminchaBeforeTzet' | 'minchaGedola' | 'minchaKetana';

/** One timing of a slot or shiur: a clock time, or a zman anchor. */
export interface SeasonTiming {
  time: string;
  endTime?: string;
  anchor?: ZmanimAnchor;
  offsetMin?: number;
  proportional?: boolean;
}

export interface PrayerTimeSlot {
  time: string;           // "HH:MM" for fixed; empty string for anchor-relative
  anchor?: ZmanimAnchor;
  offsetMin?: number;     // minutes after anchor (negative = before)
  proportional?: boolean; // if true, offsetMin is in sha'ot zmaniyot / 60 units
  days?: number[];
  /** Specific dates "YYYY-MM-DD"; when non-empty the slot happens only on those
   *  and `days` is ignored. See kehila-app/src/types/index.ts for rationale. */
  dates?: string[];        // 1=Sun … 6=Fri (7=Shabbat only in shabbat schedule)
  /** Which half of the year the slot runs in (Israel's clock change); absent =
   *  all year. Fixed and anchored slots alike. See kehila-app/src/types/index.ts. */
  season?: 'summer' | 'winter';
  /** A different timing for the winter clock; time/anchor above are then the summer
   *  timing and `season` is ignored. Mirrors the app's PrayerTimeSlot. */
  winter?: SeasonTiming;
  /** Netz minyan only: another minyan of the same prayer within `withinMin` minutes is the
   *  same gathering; list only the netz one or the other (`keep`). Mirrors the app's PrayerTimeSlot. */
  mergeNearby?: { withinMin: number; keep: 'netz' | 'other' };
  notes?: string | null;
}

export type PrayerKind = 'shacharit' | 'mincha' | 'maariv';

/** A one-off or time-boxed cancellation of a minyan. Mirrors ScheduleException in
 *  kehila-app/src/types/index.ts — keep the two equal; it is one Firestore field. */
export interface ScheduleException {
  id: string;
  from: string;          // "YYYY-MM-DD"
  to?: string;           // inclusive; absent = just `from`
  prayer: PrayerKind;
  time?: string;         // legacy: cancel the minyan at this "HH:MM"
  slotKey?: string;      // identity of one slot (see slotKeyOf); wins over `time`
  label?: string;        // the slot as the gabbai saw it
  reason?: string;
}

export interface WeeklySchedule {
  shacharit: PrayerTimeSlot[];
  mincha:    PrayerTimeSlot[];
  maariv:    PrayerTimeSlot[];
  /** Selichot minyanim — optional; see kehila-app/src/types/index.ts for why
   *  these are ordinary weekday slots rather than a seasonal structure. */
  selichot?: PrayerTimeSlot[];
  notes?: string;
}

export interface ShabbatSchedule {
  minchaFriday?: PrayerTimeSlot[];
  shacharit?:    PrayerTimeSlot[];
  mincha?:       PrayerTimeSlot[];
  maariv?:       PrayerTimeSlot[];
  notes?: string;
}

export interface Shiur {
  id: string;
  title: string;
  rabbi: string;
  days: number[] | 'daily';
  time: string;
  /** "HH:MM" end of a fixed-time shiur; absent = not stated. */
  endTime?: string;
  /** Start relative to a zman (the app's Shiur): same convention as PrayerTimeSlot; time is then ''. */
  anchor?: ZmanimAnchor;
  offsetMin?: number;
  proportional?: boolean;
  /** Runs only on this side of Israel's clock change; absent = all year. Mirrors the app's Shiur. */
  season?: 'summer' | 'winter';
  /** Winter timing of the same shiur; time/anchor/endTime above are then the summer one. */
  winter?: SeasonTiming;
  description?: string;
  /** One of the app's SHIUR_TOPICS; absent = the app infers it from the title. */
  topic?: string;
  /** Absent = not stated, open to everyone. */
  audience?: 'men' | 'women' | 'all' | 'baalei-batim';
  lastPushAt?: unknown;
}

/** A kollel or midrashia — a standing study framework that is not a shiur (see the app's types). */
export interface StudyFramework {
  id: string;
  kind: 'kollel' | 'midrashia';
  title: string;
  rabbi?: string;
  days: number[] | 'daily';
  time: string;
  endTime?: string;
  audience?: 'baalei-batim' | 'avrechim' | 'all';
  notes?: string;
}

export type SynagogueEventCategory = 'shiur' | 'community' | 'youth' | 'charity' | 'holiday' | 'announcement' | 'alert';

export interface SynagogueAnnouncement {
  id: string;
  title: string;
  description: string;
  category: SynagogueEventCategory;
  startDate: string;
  location?: string;
  isAlert: boolean;
  createdAt: string;
}

export interface Synagogue {
  /** The shul's page on kehilink.com; written by super_admin only. */
  kehilinkSlug?: string | null;
  /** Residents may ask to join this shul's community. super_admin only. */
  communityEnabled?: boolean;
  imageUrl?: string;              // primary / mood image
  images?: string[];              // additional gallery images
  /** Pan/zoom of the primary image; applies only while url === imageUrl. See utils/moodCrop. */
  imageCrop?: { url: string; zoom: number; fx: number; fy: number };
  /** Which custom decides when this shul's selichot begin — re-derived yearly.
   *  See kehila-app/src/types/index.ts. */
  selichotCustom?: 'sephardi' | 'ashkenazi';
  /** This shul's own zmanim method for its anchored prayer times; absent =
   *  follow the city's. Mirrors Synagogue.zmanimSettings in the app. */
  zmanimSettings?: ZmanimSettings;
  id: string;
  cityId: string;
  /** Which of the tenant's areas this shul is in — a regional council's
   *  settlement. Mirrors kehila-app's Synagogue.areaId. */
  areaId?: string;
  name: string;
  nusach: NusachType;
  neighborhood?: string;
  address: { he?: string; en?: string };
  phone?: string;
  rabbi?: string;
  rabbiPhone?: string;
  gabbaiName?: string;
  gabbaiPhone?: string;
  gabbaim?: { name: string; phone?: string }[];
  latitude?: number;
  longitude?: number;
  notes?: string;
  weeklySchedule: WeeklySchedule;
  shabbatSchedule?: ShabbatSchedule;
  /** Cancelled minyanim — see ScheduleException. */
  scheduleExceptions?: ScheduleException[];
  shiurim?: Shiur[];
  studyFrameworks?: StudyFramework[];
  synagogueEvents?: SynagogueAnnouncement[];
  updatedAt?: Date;
}

export type MikvehType = 'women' | 'men' | 'both';
/** Who a mikveh serves; one mikveh can serve several. */
export type MikvehAudience = 'women' | 'men' | 'kelim';
/** A fixed amenity a mikveh can be tagged with. */
export type MikvehFeature = 'parking' | 'bath' | 'duty' | 'freeBride' | 'accessible';

export interface OpeningHours {
  sunday?: string; monday?: string; tuesday?: string;
  wednesday?: string; thursday?: string; friday?: string; saturday?: string;
}

export type DayKey = 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday';

// One opening-hours block: a time range that applies to a chosen set of days.
// A day can appear in more than one block (e.g. split morning/evening hours).
// Each boundary can independently be a fixed clock time or anchor-relative
// (e.g. "shkia -30"), mirroring PrayerTimeSlot's anchor/offsetMin/proportional
// convention: the string field ('start'/'end') is '' when the corresponding
// anchor field is set.
/** A day a block of opening hours can apply to: a weekday, or the evening before / the end of a Yom Tov. */
export type HoursDayKey = DayKey | 'erevChag' | 'motzeiChag';

export interface HoursBlock {
  id: string;
  days: HoursDayKey[];
  start: string; // "HH:MM"; '' when startAnchor is set
  end: string;   // "HH:MM"; '' when endAnchor is set
  startAnchor?: ZmanimAnchor;
  startOffsetMin?: number;
  startProportional?: boolean;
  endAnchor?: ZmanimAnchor;
  endOffsetMin?: number;
  endProportional?: boolean;
  /** Runs only on that side of the clock change. Absent = all year. */
  season?: 'summer' | 'winter';
  /** Different hours on the winter clock; the block's own fields are then summer. */
  winter?: HoursTiming;
}

export type HoursTiming = Pick<HoursBlock,
  'start' | 'end' | 'startAnchor' | 'startOffsetMin' | 'startProportional' | 'endAnchor' | 'endOffsetMin' | 'endProportional'>;

// Appointment-specific settings only — the actual schedule lives on Mikveh.hoursSchedule.
export interface AppointmentConfig {
  slotDurationMin: number;
  parallelTracks: number; // concurrent prep rooms/tracks allowed to overlap; default 1
  prepMultiplier: number; // how many base slots a "prep at mikveh" appointment spans (2 or 3); default 2
}

export interface Mikveh {
  /** Who it serves. Absent on older records: derive from `type` (see utils/mikveh). */
  audiences?: MikvehAudience[];
  /** Amenity tags shown on the mikveh's page in the app. */
  features?: MikvehFeature[];
  imageUrl?: string;              // primary / atmosphere image
  images?: string[];              // additional gallery images
  /** Pan/zoom of the primary image; applies only while url === imageUrl. See utils/moodCrop. */
  imageCrop?: { url: string; zoom: number; fx: number; fy: number };
  id: string;
  cityId: string;
  /** Which of the tenant's areas this mikveh is in. Mirrors kehila-app's
   *  Mikveh.areaId. */
  areaId?: string;
  name: string;
  type: MikvehType;
  neighborhood?: string;
  address: string;
  phone?: string;
  hoursSchedule?: HoursBlock[]; // opening hours — also used to generate appointment slots
  requiresAppointment: boolean;
  appointmentPhone?: string;
  appointmentConfig?: AppointmentConfig;
  contacts?: { name: string; phone?: string }[];
  notes?: string;
  latitude?: number;
  longitude?: number;
  updatedAt?: Date;
}

export type KosherLevel = 'mehadrin' | 'regular' | 'chalav_israel' | 'bishul_israel' | 'glatt';

/** Meat / dairy / pareve — a kashrut fact, never the business's own choice. */
export type FoodType = 'meat' | 'dairy' | 'pareve';
export type HallFood = 'caterer' | 'self';
/** An event hall with no kashrut certificate. Mirrors kehila-app's Hall. */
export interface Hall {
  id: string;
  cityId: string;
  kind: 'synagogue' | 'event';
  name: string;
  synagogueId?: string;
  neighborhood?: string;
  address?: string;
  contactName?: string;
  phone?: string;
  food?: HallFood[];
  capacity?: number;
  notes?: string;
}

export type BusinessType = 'serving' | 'store' | 'catering' | 'hall' | 'factory' | 'other';

export interface KosherCertificate {
  id: string;
  /** What this certificate covers; absent = not stated yet. */
  foodTypes?: FoodType[];
  issuedBy: string;
  kosherLevel: KosherLevel[];
  validFrom: string;
  validUntil: string;
  isActive: boolean;
  notes?: string;
  imageUrl?: string;              // photo of the certificate
}

// Mirrors kehila-app's KashrutUpdate — same collection (kashrutUpdates), feeds the
// mobile app's "עדכוני כשרות" screen.
export interface KashrutUpdate {
  id: string;
  cityId: string;
  businessId: string;
  businessName: string;
  direction: 'up' | 'down';
  certType?: 'local_rabbanut' | 'badatz';
  tags: string[];
  note?: string;
  createdAt: any;
  expiresAt?: any;
}

/** A section of a larger business with its own kashrut (supermarket produce, deli, fish...).
 *  Mirrors kehila-app's BusinessDepartment. */
export interface BusinessDepartment {
  id: string;
  name: string;
  categories?: string[];
  foodTypes?: FoodType[];
  kosherLevel: KosherLevel[];
  issuedBy?: string;
  mashgiachName?: string;
  mashgiachPhone?: string;
  notes?: string;
}

export interface business {
  businessType?: BusinessType;
  /** Everything the place is; businessType mirrors the first (see kehila-app). */
  businessTypes?: BusinessType[];
  /** Framed crop of the main picture; absent = shown whole. A default crop (zoom 1, centred) is kept: it means cover. */
  imageCrop?: { url: string; zoom: number; fx: number; fy: number };
  id: string;
  cityId: string;
  /** Which of the tenant's areas this business is in. Mirrors kehila-app's
   *  Business.areaId. */
  areaId?: string;
  name: string;
  category: string;
  categories?: string[];
  neighborhood?: string;
  address: string;
  phone?: string;
  website?: string;
  description?: string;
  openingHours: OpeningHours;
  kosherCertificates: KosherCertificate[];
  departments?: BusinessDepartment[];
  contacts?: { name: string; phone?: string }[];
  latitude?: number;
  longitude?: number;
  isHidden?: boolean;
  imageUrl?: string;
  images?: string[];
  updatedAt?: Date;
}

export type EventCategory = 'shiur' | 'community' | 'youth' | 'charity' | 'holiday' | 'announcement' | 'alert';

export interface CommunityEvent {
  imageUrl?: string;              // single event picture
  /** Pan/zoom of the picture; applies only while url === imageUrl. See utils/moodCrop. */
  imageCrop?: { url: string; zoom: number; fx: number; fy: number };
  id: string;
  cityId: string;
  /** Which of the tenant's areas this event is in/for. Mirrors kehila-app's
   *  CommunityEvent.areaId. */
  areaId?: string;
  title: string;
  description: string;
  category: EventCategory;
  startDate: string;
  endDate?: string;
  location?: string;
  neighborhood?: string;
  organizer?: string;
  synagogueId?: string;
  isAlert: boolean;
  /** Who it is for; absent reads as 'all'. Mirrors kehila-app's CommunityEvent. */
  audience?: 'men' | 'women' | 'all';
  createdBy: string;
  createdAt: Date;
}

export interface PendingCommunityEvent {
  id: string;
  cityId: string;
  synagogueId?: string;
  synagogueName?: string;
  submittedBy: string;
  submittedByName?: string;
  submittedAt: unknown;
  status: 'pending' | 'approved' | 'rejected';
  title: string;
  description: string;
  category: EventCategory;
  startDate: string;
  endDate?: string;
  location?: string;
  organizer?: string;
  isAlert: boolean;
  audience?: 'men' | 'women' | 'all';
}

// ── Content reports — users flagging wrong info on a public listing ──────────
// Mirrors kehila-app/src/types/index.ts — keep the two in sync.

export type ReportEntityType = 'synagogue' | 'business' | 'mikveh' | 'event' | 'gemach';

export type ReportReason =
  | 'wrong_hours'
  | 'wrong_contact'
  | 'wrong_location'
  | 'closed'
  | 'wrong_details'
  | 'other';

export interface ContentReport {
  id: string;
  cityId: string;
  entityType: ReportEntityType;
  entityId: string;
  entityName: string;
  reason: ReportReason;
  details?: string;
  userId: string;
  userName?: string;
  status: 'open' | 'resolved' | 'dismissed';
  handledBy?: string;
  handledAt?: unknown;
  createdAt?: { seconds: number } | null;
}

// ── Areas — a regional council's settlements, or a plain city's own one ──────
// Mirrors src/types/index.ts's Area in kehila-app; see the "golden rule" there
// (a single-area city never needs this surfaced). Nothing in this console read
// areas before CemeteriesPage — no city here has more than the app-side work
// already gave it (Emek HaYarden's 22, everyone else's one isDefault).
export interface Area {
  id: string;
  cityId: string;
  name: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  /** Presence-detection radius in km. */
  radiusKm?: number;
  isDefault?: boolean;
  /** Official CBS locality code — used to look up its official street list
   *  (utils/officialStreets.ts). Absent for a city neighbourhood, which the
   *  state has no code for. */
  cbsCode?: string;
  /** For a neighbourhood nested inside another area, if that's ever needed.
   *  Every area imported or backfilled so far is top-level (null). */
  parentId?: string | null;
  /** Where this area's identity came from: the data.gov.il locality register
   *  when cbsCode is known, 'manual' for an admin-entered settlement with
   *  none, or 'backfill' for a plain city's pre-existing default area.
   *  Admin-only provenance — kehila-app's own Area mirror doesn't carry it. */
  source?: string;
}

// ── Cemeteries ────────────────────────────────────────────────────────────────

export interface Cemetery {
  id: string;
  cityId: string;
  /** Which of the tenant's area(s) this cemetery serves — plural because one
   *  cemetery can serve more than one settlement (a shared burial ground for
   *  two adjacent kibbutzim). A single-area city's one cemetery still carries
   *  this, its one area's id. */
  areaIds: string[];
  /** One of the city's neighbourhoods (City.neighborhoods). Mirrors Cemetery.neighborhood in the app. */
  neighborhood?: string;
  /** Street address, for locating the cemetery. Mirrors Cemetery.address in the app. */
  address?: string;
  name: string;
  contactName?: string;
  contactPhone?: string;
  /** A ready-to-open directions link — Waze or Google Maps, whichever the
   *  source gave. Opened as-is, not parsed for coordinates. */
  directionsUrl?: string;
  latitude?: number;
  longitude?: number;
  notes?: string;
  /** Where each plot (חלקה) is, by its name in the burial register. Mirrors
   *  Cemetery.plots in the app; pinned in CemeteryPlotsModal. */
  plots?: Record<string, { latitude: number; longitude: number }>;
  /**
   * Plots drawn as outlines with their rows, keyed like `plots` ("גוש/חלקה" where
   * the cemetery has blocks, else the plot's name). Lets a search result navigate
   * to the row and grave, not just the plot — see utils/graveLocator.ts. Drawn in
   * the console; a plot with an entry here wins over its `plots` pin.
   */
  plotShapes?: Record<string, PlotShape>;
  /** Block (גוש) outlines, by block name — drawn in the console to show where each begins. */
  blocks?: Record<string, { latitude: number; longitude: number }[]>;
  /** Plot names from the register, written by the weekly deceased sync. */
  registerPlots?: string[];
  updatedAt?: any;
}
