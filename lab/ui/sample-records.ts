// Read-only examples for the UI. These are never database records or form defaults.
type Sample = { kind: string; title: string; icon: string; description: string; detail: string }

export const sampleRecords = {
  overview: [
    {
      kind: 'ผลงานที่เผยแพร่', title: '8 โครงการ', icon: 'website',
      description: 'เปิดตัวระบบจองคิวสตูดิโอและเว็บไซต์แนะนำทีม',
      detail: 'เพิ่มขึ้น 2 โครงการในเดือนนี้',
    },
    {
      kind: 'ใบสมัครใหม่', title: '3 ใบสมัคร', icon: 'internship',
      description: 'ออกแบบผลิตภัณฑ์ 2 คน และพัฒนาเว็บ 1 คน',
      detail: 'รอตรวจใบสมัครทั้ง 3 คน',
    },
  ],
  'website-settings': [
    {
      kind: 'ข้อมูลบริษัทและแบรนด์', title: 'สตูดิโอสมมติ จำกัด', icon: 'building',
      description: 'ออกแบบและพัฒนาเว็บไซต์สำหรับธุรกิจขนาดเล็ก',
      detail: 'hello@studio.example.test',
    },
    {
      kind: 'เนื้อหาและการแสดงผล', title: 'ปุ่มเริ่มสำรวจ', icon: 'website',
      description: 'เริ่มสำรวจ · Explore the story',
      detail: 'หน้าแรก · story.start',
    },
  ],
  organization: [
    {
      kind: 'แผนกออกแบบ', title: 'นักออกแบบผลิตภัณฑ์', icon: 'personnel-work',
      description: 'ดูและแก้ไขรายละเอียดผลงานของทีม',
      detail: 'เผยแพร่ได้เมื่อผู้ดูแลอนุมัติ',
    },
    {
      kind: 'แผนกพัฒนาระบบ', title: 'นักพัฒนาเว็บ', icon: 'personnel-user',
      description: 'ดูและเพิ่มซอฟต์แวร์ในคลัง AI Express',
      detail: 'ไม่มีสิทธิ์ลบหรืออนุมัติรายการ',
    },
  ],
  profile: [
    {
      kind: 'ข้อมูลส่วนตัว', title: 'ลิน สมมติ', icon: 'personnel-user',
      description: 'นักออกแบบผลิตภัณฑ์ · แผนกออกแบบ',
      detail: 'lin@studio.example.test',
    },
    {
      kind: 'โปรไฟล์เว็บไซต์', title: 'ต้น สมมติ', icon: 'accounts',
      description: 'พัฒนาเว็บและระบบติดตามงานของทีม',
      detail: 'ton@digital.example.test',
    },
  ],
  'management-reports': [
    {
      kind: 'ผลงาน · 30 วัน', title: 'เผยแพร่ 2 โครงการ', icon: 'report',
      description: 'ช่วงก่อนหน้าเผยแพร่ 1 โครงการ',
      detail: 'เพิ่มขึ้น 1 โครงการ',
    },
    {
      kind: 'ใบสมัคร · 30 วัน', title: 'รับ 12 ใบสมัคร', icon: 'internship',
      description: 'ตรวจแล้ว 9 ใบสมัคร รอตรวจ 3 ใบสมัคร',
      detail: 'ตรวจแล้ว 75%',
    },
  ],
  'management-users': [
    {
      kind: 'เจ้าหน้าที่เนื้อหา', title: 'ลิน สมมติ', icon: 'personnel-user',
      description: 'จัดการข้อความและภาพในส่วนผลงาน',
      detail: 'lin@studio.example.test · ใช้งานอยู่',
    },
    {
      kind: 'ผู้ตรวจอ่าน', title: 'ต้น สมมติ', icon: 'eye',
      description: 'ตรวจทานข้อมูลเว็บไซต์ได้โดยแก้ไขไม่ได้',
      detail: 'ton@digital.example.test · ใช้งานอยู่',
    },
  ],
  requests: [
    {
      kind: 'รออนุมัติ', title: 'มินตรา สมมติ', icon: 'clock',
      description: 'ขอเข้าหลังบ้านเพื่อดูข้อมูลผลงาน',
      detail: 'mintra@studio.example.test',
    },
    {
      kind: 'อนุมัติแล้ว', title: 'ลิน สมมติ', icon: 'accounts',
      description: 'ได้รับสิทธิ์เจ้าหน้าที่เนื้อหา',
      detail: 'lin@studio.example.test',
    },
  ],
  'management-settings': [
    {
      kind: 'การแสดงผล', title: 'Midnight', icon: 'settings',
      description: 'พื้นหลังสีเข้ม เน้นปุ่มสีน้ำเงิน',
      detail: 'ลดการเคลื่อนไหว',
    },
    {
      kind: 'ภาษาและเวลา', title: 'ภาษาไทย', icon: 'clock',
      description: 'เขตเวลากรุงเทพฯ · UTC+7',
      detail: '1 ม.ค. 2027 เวลา 09:30 น.',
    },
  ],
  CompanyProfile: [
    {
      kind: 'สตูดิโอออกแบบ', title: 'สตูดิโอสมมติ จำกัด', icon: 'building',
      description: 'เราออกแบบเว็บไซต์และทดลองต้นแบบกับผู้ใช้งานจริง',
      detail: 'hello@studio.example.test',
    },
    {
      kind: 'ทีมพัฒนาผลิตภัณฑ์', title: 'ทีมสมมติดิจิทัล', icon: 'accounts',
      description: 'เราพัฒนาระบบจองคิวและติดตามงานให้ธุรกิจขนาดเล็ก',
      detail: 'contact@digital.example.test',
    },
  ],
  WebsiteContent: [
    {
      kind: 'ปุ่มบนหน้าแรก', title: 'story.start', icon: 'arrow',
      description: 'เริ่มสำรวจ',
      detail: 'Explore the story',
    },
    {
      kind: 'เมนูเว็บไซต์', title: 'label.services', icon: 'menu',
      description: 'บริการของเรา',
      detail: 'Our services',
    },
  ],
  Person: [
    {
      kind: 'แผนกออกแบบ', title: 'ลิน สมมติ', icon: 'personnel-user',
      description: 'นักออกแบบผลิตภัณฑ์ ดูแลต้นแบบและทดสอบการจองคิวบนมือถือ',
      detail: 'หน้าโปรไฟล์ lin-design',
    },
    {
      kind: 'แผนกพัฒนาระบบ', title: 'ต้น สมมติ', icon: 'personnel-user',
      description: 'นักพัฒนาเว็บ ดูแลระบบติดตามงานและการแจ้งเตือน',
      detail: 'หน้าโปรไฟล์ ton-dev',
    },
  ],
  Project: [
    {
      kind: 'ผลงานเด่น', title: 'จองคิวสตูดิโอ', icon: 'clock',
      description: 'เลือกช่วงเวลาว่างและยืนยันการนัดหมายบนมือถือ',
      detail: 'ลิน ออกแบบหน้าจอ · ภาพปกและภาพตัวอย่าง 3 ภาพ',
    },
    {
      kind: 'ฉบับร่าง', title: 'กระดานติดตามงาน', icon: 'report',
      description: 'รวมงานที่รอตรวจและกำหนดส่งของแต่ละทีมไว้ในหน้าเดียว',
      detail: 'ต้น พัฒนาเว็บ · ภาพปกและภาพตัวอย่าง 2 ภาพ',
    },
  ],
  Partner: [
    {
      kind: 'นิติบุคคล', title: 'สตูดิโอสมมติ จำกัด', icon: 'building',
      description: 'ออกแบบและทดสอบผลิตภัณฑ์ดิจิทัล',
      detail: 'studio.example.test',
    },
    {
      kind: 'บุคคลธรรมดา', title: 'มินตรา สมมติ', icon: 'personnel-user',
      description: 'นักวาดภาพประกอบอิสระสำหรับเว็บไซต์',
      detail: 'mintra.example.test',
    },
  ],
  Service: [
    {
      kind: 'เว็บ', title: 'ออกแบบเว็บไซต์', icon: 'website',
      description: 'วางโครงหน้าเว็บและทำต้นแบบสำหรับมือถือและคอมพิวเตอร์',
      detail: 'studio.example.test/web',
    },
    {
      kind: 'เชื่อมต่อระบบ', title: 'เชื่อมระบบจองคิว', icon: 'database',
      description: 'ส่งรายการจองที่ยืนยันแล้วเข้าปฏิทินของทีม',
      detail: 'digital.example.test/booking',
    },
  ],
  NetworkNode: [
    {
      kind: 'ทีมออกแบบ', title: 'สตูดิโอสมมติ', icon: 'building',
      description: 'รับโจทย์จากลูกค้าและจัดทำต้นแบบหน้าจอ',
      detail: 'studio.example.test',
    },
    {
      kind: 'ทีมพัฒนา', title: 'ทีมสมมติดิจิทัล', icon: 'accounts',
      description: 'นำต้นแบบมาพัฒนาเป็นเว็บและส่งให้ทีมออกแบบตรวจงาน',
      detail: 'digital.example.test',
    },
  ],
  NetworkEdge: [
    {
      kind: 'ส่งต่องานออกแบบ', title: 'ส่งต้นแบบหน้าจอ', icon: 'arrow',
      description: 'สตูดิโอสมมติ → ทีมสมมติดิจิทัล',
      detail: 'Share screen prototypes',
    },
    {
      kind: 'ส่งกลับเพื่อตรวจงาน', title: 'ส่งเว็บให้ตรวจ', icon: 'arrow',
      description: 'ทีมสมมติดิจิทัล → สตูดิโอสมมติ',
      detail: 'Send website for review',
    },
  ],
  InternshipCohort: [
    {
      kind: 'ฝึกงานด้านออกแบบ', title: 'รุ่น 01 · ออกแบบประสบการณ์ผู้ใช้', icon: 'personnel-study',
      description: '1 มิ.ย. – 31 ส.ค. 2569',
      detail: 'ลิน สมมติ · ออกแบบต้นแบบระบบจองคิว',
    },
    {
      kind: 'ฝึกงานด้านพัฒนา', title: 'รุ่น 02 · พัฒนาเว็บ', icon: 'personnel-study',
      description: '1 ก.ย. – 30 พ.ย. 2569',
      detail: 'ต้น สมมติ · พัฒนากระดานติดตามงาน',
    },
  ],
  InternshipApplication: [
    {
      kind: 'ได้รับแล้ว', title: 'ฟ้า สมมติ', icon: 'file',
      description: 'วิทยาลัยศิลป์สมมติ · สนใจออกแบบหน้าจอมือถือ',
      detail: 'portfolio.example.test/fah',
    },
    {
      kind: 'กำลังตรวจ', title: 'นที สมมติ', icon: 'search',
      description: 'สถาบันเทคโนโลยีสมมติ · สนใจพัฒนาเว็บ',
      detail: 'portfolio.example.test/natee',
    },
  ],
  AiExpressSoftware: [
    {
      kind: 'ตรวจแล้ว · เผยแพร่', title: 'Studio Notes', icon: 'file',
      description: 'สรุปข้อเสนอแนะจากการทดสอบต้นแบบเป็นรายการแก้ไข',
      detail: 'studio-demo/notes · รุ่น 1.2.0',
    },
    {
      kind: 'กำลังตรวจ · ยังไม่เผยแพร่', title: 'Board Sorter', icon: 'ai',
      description: 'จัดกลุ่มงานบนกระดานตามหัวข้อและกำหนดส่ง',
      detail: 'studio-demo/board-sorter · รุ่น 0.8.0',
    },
  ],
  AiExpressPrompt: [
    {
      kind: 'ข้อความบนเว็บ · อนุมัติ', title: 'ปุ่มยืนยันการจอง', icon: 'edit',
      description: 'เขียนข้อความบนปุ่มยืนยันวันและเวลานัดให้สั้นและชัดเจน',
      detail: 'ผลลัพธ์ “ยืนยันเวลานัด”',
    },
    {
      kind: 'วางแผนงาน · รอพิจารณา', title: 'ตรวจหน้าจอก่อนส่งงาน', icon: 'ai',
      description: 'เขียนรายการตรวจหน้าจอจองคิวบนมือถือ 3 ข้อ',
      detail: 'ผลลัพธ์ “เลือกวันได้ เห็นเวลาว่าง ยืนยันคิวได้”',
    },
  ],
  AiExpressSetting: [
    {
      kind: 'คลังซอฟต์แวร์', title: 'catalog', icon: 'database',
      description: 'เก็บเลขลำดับล่าสุดของซอฟต์แวร์ในคลัง',
      detail: 'ลำดับ 2',
    },
    {
      kind: 'คลังพรอมต์', title: 'prompt-examples-v1', icon: 'settings',
      description: 'ระบุว่าเพิ่มชุดพรอมต์ตัวอย่างรุ่นแรกแล้ว',
      detail: 'ลำดับ 0',
    },
  ],
} as const satisfies Record<string, readonly [Sample, Sample]>
