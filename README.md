# MEPT-REBUILD v1 · หลังบ้านทดสอบ

ต้นแบบหลังบ้านและหน้าบัญชีใช้ฐาน MongoDB ที่เปิดเฉพาะในเครื่องและใช้ข้อมูลทดสอบ ดู [แบบข้อมูลเดิม](lab/DESIGN.md) และ [ขั้นตอนบัญชีและผลตรวจ](lab/AUTH.md)

## เปิดในเครื่อง

ติดตั้ง [Git](https://git-scm.com/downloads) และ [Node.js 22 LTS](https://nodejs.org/en/download) ตามเวอร์ชันที่ทีมใช้ใน `.nvmrc` จากนั้นโคลนโปรเจกต์แล้วเปิดเทอร์มินัลในโฟลเดอร์นั้น

<<<<<<< HEAD
Google ใช้คู่ AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET หรือ MEPT_GOOGLE_ID / MEPT_GOOGLE_SECRET จากเทอร์มินัลหรือจาก .env ของหลังบ้าน สำหรับค่าทดสอบอื่นให้ตั้งในเทอร์มินัลหรือใช้ node --env-file=.env.auth lab/run.mjs ดูรายชื่อและความหมายใน [คู่มือบัญชี](lab/AUTH.md) ตัวเปิดจะใช้ Node, Prisma 6 และ MongoDB ที่มีอยู่ในเครื่อง ฐาน mongoDBTEST ของโหมด dev เก็บใต้ .lab-runtime/data/mongoDBTEST และไม่ใช้ DATABASE_URL ของระบบจริง หาก mongod อยู่ตำแหน่งอื่น ให้กำหนด MEPT_MONGOD เป็นพาธของไฟล์ที่มีอยู่
=======
```sh
git clone https://github.com/MEE-POONG/me-prompt-tec-dashboard.git
cd me-prompt-tec-dashboard
npm ci
npm run dev
```

บน Windows PowerShell ใช้ `npm.cmd` แทน `npm` ได้หากเครื่องบล็อก `npm.ps1`

เปิด [หน้าล็อกอิน](http://127.0.0.1:4338/) เมื่อตัวเปิดแสดง URL ในเทอร์มินัล การรันครั้งแรกต้องใช้อินเทอร์เน็ตเพื่อดาวน์โหลด MongoDB 8.0.17 และ Prisma engine ฐาน `mongoDBTEST` ของแต่ละเครื่องเก็บใต้ `.lab-runtime/data/mongoDBTEST` หากมี `mongod` อยู่แล้ว ตั้ง `MEPT_MONGOD` เป็นพาธของไฟล์นั้นได้

### เข้าด้วยบัญชีทดสอบของตัวเอง

คัดลอก `.env.auth.example` เป็น `.env.auth` แล้วกรอก `ADMIN_EMAIL` และตั้ง `MEPT_OWNER_TEMP_PASSWORD` ความยาว 15–128 ตัวอักษรของตัวเอง

```powershell
Copy-Item .env.auth.example .env.auth
```

บน macOS หรือ Linux ใช้ `cp .env.auth.example .env.auth` จากนั้นรัน `npm run dev` และใช้รหัสชั่วคราวเพื่อเข้าหน้าตั้งค่าบัญชีครั้งแรก แอปโหลด `.env.auth` อัตโนมัติและ Git จะข้ามไฟล์นี้ ดูตัวเลือก Google และ SMTP ใน [คู่มือบัญชี](lab/AUTH.md)

### ใช้ Docker Compose

หากเครื่องมี [Docker พร้อม Compose](https://docs.docker.com/compose/install/) ให้สร้าง `.env.auth` ตามขั้นตอนด้านบนแล้วรัน

```sh
docker compose up --build
```

เปิด [หน้าล็อกอิน](http://127.0.0.1:4338/) จากเครื่องตัวเอง รันทีละวิธีกับ `npm run dev` เพราะใช้พอร์ตเดียวกัน ใช้ `docker compose down` เมื่อต้องการหยุด ข้อมูลทดสอบของ Docker จะอยู่ใน volume `lab-runtime`

## แก้โค้ดร่วมกันบน GitHub

1. เจ้าของ repository เพิ่มเพื่อนใน [Settings → Collaborators ของ repository](https://github.com/MEE-POONG/me-prompt-tec-dashboard/settings/access) ให้เพื่อนตอบรับคำเชิญแล้วโคลนโปรเจกต์
2. ก่อนแก้แต่ละงาน ให้ดึง `master` ล่าสุดแล้วสร้าง branch เช่น `git switch -c feature/project-form`
3. รัน `npm test` แล้ว commit และ push branch ของตัวเอง เช่น `git push -u origin feature/project-form`
4. เปิด Pull Request เข้า `master` ให้เพื่อนรีวิว GitHub Actions จะรันทดสอบบน Windows, macOS Intel และ Apple Silicon, Ubuntu x64 และ ARM64 พร้อมตรวจการเปิดแอปผ่าน Docker Compose

ทีมแชร์โค้ดและชุดทดสอบผ่าน GitHub ส่วนบัญชีและข้อมูลทดสอบอยู่ในฐานข้อมูลของแต่ละเครื่อง
>>>>>>> codex/team-dev-setup

## ตรวจซ้ำ

- `npm test` ตรวจ CRUD เดิมของ 20 โมเดล รวมถึงการสมัคร อนุมัติ Google จำลอง รหัสครั้งแรก และสิทธิ์จาก API
- GET /healthz ตรวจตัวแอป และ GET /readyz ตรวจการตอบสนองจาก MongoDB
- [หลักฐานระยะออกแบบเดิม](lab/QA.md) ใช้ทบทวนฟอร์มข้อมูลระยะที่ 1 ซึ่งยังใช้บัญชีและบทบาทจำลอง
