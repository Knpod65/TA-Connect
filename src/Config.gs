/**
 * Config.gs
 * ค่าคงที่ทั้งระบบ: ชื่อชีต หัวคอลัมน์ บทบาท สถานะ ขีดจำกัด และค่าเริ่มต้นของ Settings
 * โค้ดส่วนอื่นอ้างชื่อคอลัมน์จากที่นี่เท่านั้น ห้ามใช้เลขคอลัมน์ตายตัว (BLUEPRINT 5.1)
 */

var CONFIG = Object.freeze({
  APP_VERSION: '0.3.0',

  /** Script Properties (ไม่ส่งไป client และไม่อยู่ในชีต) */
  PROP: Object.freeze({
    DB_ID: 'DB_SPREADSHEET_ID',
    ARCHIVE_ID: 'ARCHIVE_SPREADSHEET_ID',
    SECRET: 'SESSION_SECRET',
    // อีเมลผู้ดูแลคนแรก คั่นด้วยจุลภาค ตั้งใน Project Settings → Script properties (ไม่เก็บในโค้ดเพราะ repo เป็น public)
    ADMIN_EMAILS: 'ADMIN_EMAILS'
  }),

  SHEET: Object.freeze({
    SETTINGS: 'Settings',
    USERS: 'Users',
    MAJORS: 'Majors',
    STUDENTS: 'Students',
    LOGS: 'Work_Logs',
    ROUNDS: 'Round_Status',
    SESSIONS: 'Sessions',
    AUDIT: 'Audit_Log',
    IMPORT: 'Import_Roster'
  }),

  /** หัวคอลัมน์ของทุกชีต (ลำดับนี้ใช้ตอน Setup เท่านั้น การอ่านเขียนจับคู่ด้วยชื่อ) */
  HEADERS: Object.freeze({
    Settings: ['Key', 'Value', 'Updated_By', 'Updated_At'],
    Users: ['User_ID', 'Email', 'Display_Name', 'Roles', 'Unit', 'Is_Active',
      'Created_By', 'Created_At', 'Updated_By', 'Updated_At'],
    Majors: ['Major_Code', 'Name_TH', 'Name_EN', 'Aliases',
      'Created_By', 'Created_At', 'Updated_By', 'Updated_At'],
    Students: ['Student_ID', 'User_ID', 'Title', 'First_Name', 'Last_Name', 'Major_Code',
      'Supervisor_User_ID', 'Is_Active', 'Created_By', 'Created_At', 'Updated_By', 'Updated_At'],
    Work_Logs: ['Log_ID', 'Student_ID', 'Work_Date', 'Round_No', 'Task', 'Done_For', 'Minutes',
      'Is_Deleted', 'Created_By', 'Created_At', 'Updated_By', 'Updated_At'],
    Round_Status: ['Student_ID', 'Round_No', 'Status', 'Version_No', 'Confirmed_At', 'Is_Late',
      'Last_Updated_At', 'Snapshot_Minutes', 'Uploaded_Marked', 'Uploaded_Marked_At',
      'Approval_Status', 'Approved_By', 'Approved_At',
      'Created_By', 'Created_At', 'Updated_By', 'Updated_At'],
    Sessions: ['Token_Hash', 'User_ID', 'Expires_At', 'Created_At'],
    Audit_Log: ['Audit_ID', 'At', 'By_User_ID', 'Action', 'Entity', 'Entity_ID', 'Detail']
  }),

  /** คอลัมน์ที่ต้องตั้งรูปแบบเป็น Plain text เพื่อกันชีตแปลงรหัสหรือวันที่เอง */
  TEXT_COLUMNS: Object.freeze({
    Settings: ['Key', 'Value'],
    Students: ['Student_ID'],
    Work_Logs: ['Log_ID', 'Student_ID', 'Work_Date'],
    Round_Status: ['Student_ID']
  }),

  /** ชีตที่ล้างตอนเริ่มเทอมใหม่ (หลังคัดลอกไป Archive) */
  TERM_DATA_SHEETS: Object.freeze(['Students', 'Work_Logs', 'Round_Status', 'Sessions', 'Audit_Log']),

  ROLE: Object.freeze({ TA: 'TA', SUPERVISOR: 'SUPERVISOR', ADMIN: 'ADMIN' }),
  ROUND_STATUS: Object.freeze({ OPEN: 'OPEN', CONFIRMED: 'CONFIRMED' }),
  ROUNDS: Object.freeze([1, 2]),

  AUDIT: Object.freeze({
    LOG_CREATE: 'LOG_CREATE', LOG_UPDATE: 'LOG_UPDATE', LOG_DELETE: 'LOG_DELETE',
    ROUND_CONFIRM: 'ROUND_CONFIRM', ROUND_CANCEL: 'ROUND_CANCEL', ROUND_REOPEN: 'ROUND_REOPEN',
    UPLOAD_MARK: 'UPLOAD_MARK', SETTINGS_UPDATE: 'SETTINGS_UPDATE', IMPORT: 'IMPORT',
    TERM_ROLLOVER: 'TERM_ROLLOVER', LOGIN: 'LOGIN', LOGOUT: 'LOGOUT',
    USER_UPDATE: 'USER_UPDATE', PILOT_PUSH: 'PILOT_PUSH', MAJOR_UPDATE: 'MAJOR_UPDATE'
  }),

  ID_PREFIX: Object.freeze({ USER: 'USR-', LOG: 'LOG-', AUDIT: 'AUD-' }),

  /** เพดานทางเทคนิคที่ไม่ใช่นโยบาย (นโยบาย เช่น จำนวนคำของภาระงาน อยู่ใน Settings) */
  LIMIT: Object.freeze({
    NAME_CHARS: 120,
    MINUTES_MIN: 1,
    MINUTES_MAX: 1440,
    AUDIT_DETAIL_CHARS: 1000,
    IMPORT_ROWS: 500
  }),

  LOCK: Object.freeze({ WAIT_MS: 10000, ATTEMPTS: 3, BACKOFF_MS: 300 }),

  CACHE: Object.freeze({
    TTL_SEC: 600,
    KEY: Object.freeze({
      SETTINGS: 'tc:settings',
      USERS: 'tc:users',
      MAJORS: 'tc:majors',
      STUDENTS: 'tc:students',
      SESSION: 'tc:sess:',
      OTP: 'tc:otp:',
      OTP_SENT: 'tc:otpsent:'
    })
  }),

  /** ค่าเริ่มต้นของ Settings (Setup เขียนเฉพาะ Key ที่ยังไม่มี) */
  DEFAULT_SETTINGS: Object.freeze({
    APP_TITLE: 'TA-Connect',
    FACULTY_NAME: 'คณะรัฐศาสตร์และรัฐประศาสนศาสตร์ มหาวิทยาลัยเชียงใหม่',
    TERM_LABEL: '2/2569',
    TERM_START: '2026-11-16',
    TERM_END: '2027-03-12',
    R1_START: '2026-11-16',
    R1_END: '2027-01-24',
    R2_START: '2027-01-23',
    R2_END: '2027-03-12',
    TARGET_MINUTES: '4800',
    PDF_NOTES: [
      'นักศึกษาต้องให้อาจารย์หรือเจ้าหน้าที่ที่มอบหมายงานเซ็นรับรองการปฏิบัติงานของนักศึกษาก่อนส่งเข้ามาใน Assignment ของ Microsoft Team',
      'นักศึกษาสามารถ Print ตารางปฏิบัติงานที่กรอกเสร็จเรียบร้อยแล้วให้อาจารย์หรือเจ้าหน้าที่เซ็นรับรอง หรือสามารถเซ็นเป็นลายเซ็นอิเล็กทรอนิกส์ได้',
      'ให้นักศึกษาส่งไฟล์ตารางปฏิบัติงานที่กรอกรายละเอียดและมีลายเซ็นรับรองเรียบร้อยเข้ามาใน Assignment ของ Microsoft Team ภายในวันและเวลาที่กำหนด ในกรณีที่นักศึกษาไม่ส่งตารางปฏิบัติงานภายในวันและเวลาที่กำหนด โดยไม่มีการแจ้งเหตุผลที่เหมาะสม จะมีผลต่อการประเมินการให้ค่าตอบแทน และการพิจารณาการสมัครของทุนนักศึกษาผู้ช่วยงาน (TA) ในภาคการศึกษาต่อไป'
    ].join('\n'),
    MAIL_SENDER_NAME: 'TA-Connect',
    MAIL_REPLY_TO: '',
    OTP_TTL_MIN: '10',
    OTP_MAX_TRIES: '5',
    OTP_RESEND_SEC: '60',
    SESSION_DAYS: '7',
    PILOT_SHEET_ID: '',
    PILOT_TAB: 'import_TA',
    TASK_MAX_WORDS: '1000',
    TASK_MAX_CHARS: '8000',
    DONE_FOR_MAX_CHARS: '120'
  }),

  /**
   * Key ที่ผู้ดูแลแก้ผ่านหน้าเว็บได้ = ทุก Key ใน Settings (Kinom 30 พ.ย. 2569: ค่าที่อาจเปลี่ยนต้องแก้ได้โดยไม่แก้โค้ด)
   * กติกาตรวจของแต่ละ Key อยู่ที่ SETTING_RULES_ ใน Services.gs
   */
  EDITABLE_SETTINGS: Object.freeze([
    'TERM_LABEL', 'TERM_START', 'TERM_END', 'R1_START', 'R1_END', 'R2_START', 'R2_END',
    'TARGET_MINUTES', 'PDF_NOTES',
    'TASK_MAX_WORDS', 'TASK_MAX_CHARS', 'DONE_FOR_MAX_CHARS',
    'APP_TITLE', 'FACULTY_NAME', 'MAIL_SENDER_NAME', 'MAIL_REPLY_TO',
    'OTP_TTL_MIN', 'OTP_MAX_TRIES', 'OTP_RESEND_SEC', 'SESSION_DAYS',
    'PILOT_SHEET_ID', 'PILOT_TAB'
  ]),

  DEFAULT_MAJORS: Object.freeze([
    ['POL', 'รัฐศาสตร์', 'Political Science', 'รัฐศาสตร์|การเมืองการปกครอง|สาขาวิชารัฐศาสตร์|Political Science'],
    ['PA', 'รัฐประศาสนศาสตร์', 'Public Administration', 'รัฐประศาสนศาสตร์|รปศ.|สาขาวิชารัฐประศาสนศาสตร์|Public Administration'],
    ['IA', 'ความสัมพันธ์ระหว่างประเทศ', 'International Affairs', 'ความสัมพันธ์ระหว่างประเทศ|การระหว่างประเทศ|IR|International Affairs|International Relations']
  ]),

  /** หัวตารางที่แอปตรวจสอบชั่วโมงตัวนำร่องอ่านได้ (design doc 12.3) */
  EXPORT_HEADERS: Object.freeze([
    'ลำดับที่', 'ชื่อ-สกุล', 'รหัสนักศึกษา',
    'จำนวนชั่วโมง รอบที่ 1', 'อัปเดตล่าสุด รอบที่ 1',
    'จำนวนชั่วโมง รอบที่ 2', 'อัปเดตล่าสุด รอบที่ 2',
    'รวม', 'อัปเดตล่าสุด รวม'
  ])
});
