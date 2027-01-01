# MEPT-REBUILD · หลังบ้าน ME PROMPT TEC

หลังบ้านจัดการข้อมูลเว็บไซต์และบัญชีผู้ดูแลบน MongoDB ดู [แบบข้อมูลเดิม](lab/DESIGN.md) และ [ขั้นตอนบัญชีและผลตรวจ](lab/AUTH.md)

## เปิดในเครื่อง

ติดตั้ง [Git](https://git-scm.com/downloads) และ [Node.js 22 LTS รุ่น 22.18 ขึ้นไป](https://nodejs.org/en/download) ตามเวอร์ชันที่ทีมใช้ใน `.nvmrc` จากนั้นโคลนโปรเจกต์แล้วเปิดเทอร์มินัลในโฟลเดอร์นั้น

```sh
git clone https://github.com/MEE-POONG/me-prompt-tec-dashboard.git
cd me-prompt-tec-dashboard
npm ci
npm run dev
```

บน Windows PowerShell ใช้ `npm.cmd` แทน `npm` ได้หากเครื่องบล็อก `npm.ps1`

เปิด [หน้าล็อกอิน](http://localhost:10003/) เมื่อตัวเปิดแสดง URL ในเทอร์มินัล การรันครั้งแรกอาจต้องดาวน์โหลด MongoDB และ Prisma engine โหมดเครื่องเดียวใช้ฐาน `mongoDBTEST` สำหรับบัญชีและเซสชันของหลังบ้าน หากมี `mongod` อยู่แล้ว ตั้ง `MEPT_MONGOD` เป็นพาธของไฟล์นั้นได้

`npm run dev` ใช้พอร์ต HTTP `10003` (เปลี่ยนได้ด้วย `MEPT_PORT`) และ MongoDB พอร์ต `27338` สำหรับฐาน `mongoDBTEST` เปิดได้ทีละหนึ่งโปรเซสต่อฐาน ถ้าหลังบ้านเปิดอยู่แล้วให้ใช้ URL เดิม เมื่อต้องการโหลดโค้ดหรือค่าใหม่ ให้กด Ctrl+C ในเทอร์มินัลที่เปิดไว้แล้วรันใหม่ ข้อมูลอยู่ในโฟลเดอร์เดิม

### จัดการข้อมูลเว็บไซต์

เมื่อตั้ง `DATABASE_URL` หลังบ้านใช้ฐานเดียวกับ API ของเว็บไซต์ และใช้ `AI_EXPRESS_MONGODB_URL` สำหรับข้อมูล AI Express หากกำหนดฐานแยก ตัวรันอ่านค่าจาก `.env` ของหลังบ้าน แล้วใช้ค่าจาก `.env` ของเว็บไซต์ใน checkout ข้างกันและ environment ของโปรเซสตามลำดับ การเตรียม schema อัตโนมัติทำในฐานบัญชี `mongoDBTEST`

หากต้องการสร้าง Prisma Client และอัปเดต schema ด้วยตนเอง ให้เปิดเทอร์มินัลในโฟลเดอร์หลังบ้านแล้วรันคำสั่งต่อไปนี้

```sh
npx prisma generate
npx prisma db push
npm run dev
```

`prisma db push` ใช้ schema ใน `prisma/mongodb.prisma` และเปลี่ยน schema ของฐานตาม `DATABASE_URL` จาก environment ของเทอร์มินัลหรือไฟล์ `.env` ของหลังบ้าน ตรวจปลายทางก่อนรัน บน PowerShell ใช้ `npx.cmd` และ `npm.cmd` ได้หากเครื่องบล็อกสคริปต์ `.ps1`

เปิดทั้งระบบจากโปรเจกต์เว็บไซต์ด้วย `npm run dev:connected` หลังบันทึกข้อมูลให้เปิดหรือรีเฟรชหน้าเว็บเพื่ออ่านค่าล่าสุด ผลงานและรายการที่มีสถานะเผยแพร่จะแสดงเมื่อเผยแพร่แล้ว หากต้องการทดลองกับข้อมูลแยก ให้ใช้ `npm run dev -- --test`

### ทดลองด้วยข้อมูลจำลอง

รัน `npm.cmd run dev -- --demo` แล้วเปิด [หลังบ้านเดโม](http://localhost:10004/) ด้วยบัญชี `admin@example.test` และรหัสผ่าน `Mept-Demo-Preview-2027` เดโมเปิดเฉพาะในเครื่องและใช้ MongoDB ชั่วคราวที่สร้างใหม่ทุกครั้ง มีตัวอย่างบุคลากร แผนก ตำแหน่ง ผลงานพร้อมอัลบั้ม พันธมิตร บริการ โครงข่าย ฝึกงาน AI Express และบัญชีตัวอย่างสำหรับหน้าอนุมัติและรายงาน

### ใช้หลังบ้านร่วมกันหลายเครื่อง

ตั้ง `MEPT_SHARED_ACCOUNTS=1` ใน `.env.auth` ให้หลังบ้านใช้ collection บัญชีและเซสชันของตัวเองภายใน MongoDB ที่ `DATABASE_URL` ชี้อยู่ ตรวจว่าในฐานนั้นมีบัญชีผู้ดูแลสูงสุดที่อนุมัติแล้วหนึ่งบัญชีและใช้ `ADMIN_EMAIL` ตรงกัน ระบบใช้โปรไฟล์และสถานะการตั้งค่าครั้งแรกจากบัญชีเดิม แต่ละเครื่องเข้าสู่ระบบและได้เซสชันของตัวเอง

กำหนด `DATABASE_URL` ใน `.env` ของเว็บไซต์ให้ตรงกันทุกเครื่อง หากแยกฐาน AI Express ให้กำหนด `AI_EXPRESS_MONGODB_URL` ให้ชี้ฐานร่วมชุดเดียวกันด้วย เมื่อเว้นค่านี้ทั้งสองเครื่องจะใช้ฐานเว็บไซต์สำหรับ AI Express เปิดด้วย `npm run dev:connected` แล้วตรวจว่าเมนูด้านข้างขึ้น **MongoDB · บัญชีกลาง**

ตรวจชุดข้อมูลต้นทางก่อนนำบัญชีที่ตั้งค่าแล้วหรือรายการ AI Express เดิมไปยังฐานกลาง ค่า `localhost` และ `127.0.0.1` ชี้กลับมาที่เครื่องที่เปิดแอปแต่ละเครื่อง เก็บ URL และข้อมูลเชื่อมต่อไว้ในไฟล์ตั้งค่าในเครื่อง

### ต่อ MongoDB ของสภาพแวดล้อมทดสอบโดยตรง

ถ้ามี MongoDB Replica Set สำหรับทดสอบที่เปิดแยกไว้แล้ว ให้ตั้ง `MEPT_TEST_DATABASE_URL` ใน `.env.auth` หรือ environment ของโปรเซสหลังบ้าน โดยระบุชื่อฐาน `mongoDBTEST` และ URL ที่โปรเซสหลังบ้านเข้าถึงได้ เช่น

```dotenv
MEPT_TEST_DATABASE_URL=mongodb://127.0.0.1:27338/mongoDBTEST?replicaSet=meptTest&serverSelectionTimeoutMS=3000
```

เปิด MongoDB ก่อนรัน `npm run dev` บัญชีเชื่อมต่อต้องมีสิทธิ์อ่าน เขียน และจัดการดัชนีบนฐานนี้ เมื่อหยุดหรือเปิดหลังบ้านใหม่ MongoDB และข้อมูลในฐานยังอยู่ ให้เปิด `/readyz` เพื่อตรวจว่าแอปเชื่อมฐานได้

ถ้าแยก MongoDB ในเครื่องมาจากตัวเปิดเดิม ให้ใช้โฟลเดอร์ข้อมูล พอร์ต และชื่อ Replica Set เดิมหลังตัวเปิดหยุดแล้ว ในเทอร์มินัลของ MongoDB ให้รันคำสั่งนี้จากโฟลเดอร์โปรเจกต์โดยใช้พาธ `mongod` ที่มีในเครื่อง

```sh
mongod --bind_ip 127.0.0.1 --port 27338 --replSet meptTest --dbpath .lab-runtime/data/mongoDBTEST
```

### เข้าด้วยบัญชีทดสอบของตัวเอง

คัดลอก `.env.auth.example` เป็น `.env.auth` แล้วกรอก `ADMIN_EMAIL` และตั้ง `MEPT_OWNER_TEMP_PASSWORD` ความยาว 15–128 ตัวอักษรของตัวเอง

```powershell
Copy-Item .env.auth.example .env.auth
```

บน macOS หรือ Linux ใช้ `cp .env.auth.example .env.auth` จากนั้นรัน `npm run dev` และใช้รหัสชั่วคราวเพื่อเข้าหน้าตั้งค่าบัญชีครั้งแรก แอปโหลด `.env.auth` อัตโนมัติและ Git จะข้ามไฟล์นี้ ดูตัวเลือก Google และ SMTP ใน [คู่มือบัญชี](lab/AUTH.md)

### อัปโหลดรูปผ่าน ME Resource

ตั้ง `ME_RESOURCE_PROJECT_CODE` และ `ME_RESOURCE_API_KEY` ของโปรเจกต์ใน `.env.auth` หรือ environment ฝั่งเซิร์ฟเวอร์ ใช้คีย์ที่มีสิทธิ์ `FILE_UPLOAD`, `FILE_DOWNLOAD` และ `FILE_DELETE` สำหรับเก็บกวาดรูปใหม่เมื่อบันทึกรายการล้มเหลว

ถ้าได้รับ `IP_NOT_ALLOWED` ให้ตรวจ IP ขาออกของเซิร์ฟเวอร์หลังบ้านกับรายการ Allowed IP ของคีย์ใน ME Resource

โลโก้บริษัทและรูปที่เลือกจากฟอร์มบุคลากรอัปโหลดผ่าน Cloudflare Images โดย [ME Resource](https://resource.me-prompt-technology.com/) ผู้มีลิงก์เปิดรูปเหล่านี้ได้ หลังบ้านปรับภาพที่มีด้านใดด้านหนึ่งต่ำกว่า 1080 พิกเซลให้ผ่านขั้นต่ำ รูปแบบ Private อ่านผ่านสิทธิ์ของรายการ และรูปเก่าใน MongoDB ยังอ่านได้ การแทนรูปหรือถอดรูปจะอัปเดตการอ้างอิงของรายการ

รูปโปรไฟล์บุคลากรรองรับ JPG, PNG และ WebP สูงสุด 5 MB หลังบ้านแปลงเป็น WebP และเก็บรหัสไฟล์ในรายการบุคลากร โดยการเผยแพร่โปรไฟล์บนเว็บไซต์ยังใช้การตั้งค่าการแสดงผลของรายการ โหมด `--demo` เก็บรูปบุคลากรใน MongoDB ชั่วคราว

### ใช้ Docker Compose

หากเครื่องมี [Docker พร้อม Compose](https://docs.docker.com/compose/install/) ให้สร้าง `.env.auth` ตามขั้นตอนด้านบนแล้วรัน

```sh
docker compose up --build
```

เปิด [หน้าล็อกอิน](http://localhost:10003/) จากเครื่องตัวเอง รันทีละวิธีกับ `npm run dev` เพราะใช้พอร์ตเดียวกัน ใช้ `docker compose down` เมื่อต้องการหยุด ข้อมูลทดสอบของ Docker จะอยู่ใน volume `lab-runtime`

## แก้โค้ดร่วมกันบน GitHub

1. เจ้าของ repository เพิ่มเพื่อนใน [Settings → Collaborators ของ repository](https://github.com/MEE-POONG/me-prompt-tec-dashboard/settings/access) ให้เพื่อนตอบรับคำเชิญแล้วโคลนโปรเจกต์
2. ก่อนแก้แต่ละงาน ให้ดึง `master` ล่าสุดแล้วสร้าง branch เช่น `git switch -c feature/project-form`
3. รัน `npm test` แล้ว commit และ push branch ของตัวเอง เช่น `git push -u origin feature/project-form`
4. เปิด Pull Request เข้า `master` ให้เพื่อนรีวิว GitHub Actions จะรันทดสอบบน Windows, macOS Intel และ Apple Silicon, Ubuntu x64 และ ARM64 พร้อมตรวจการเปิดแอปผ่าน Docker Compose

ทีมแชร์โค้ดและชุดทดสอบผ่าน GitHub ส่วนบัญชีและข้อมูลทดสอบอยู่ในฐานข้อมูลของแต่ละเครื่อง

## ตรวจซ้ำ

- `npm test` ตรวจ CRUD เดิมของ 20 โมเดล รวมถึงการสมัคร อนุมัติ Google จำลอง รหัสครั้งแรก และสิทธิ์จาก API
- `npm run typecheck` ตรวจซอร์ส TypeScript ของเซิร์ฟเวอร์และหน้าเว็บ
- GET /healthz ตรวจตัวแอป และ GET /readyz ตรวจการตอบสนองจาก MongoDB
- [หลักฐานระยะออกแบบเดิม](lab/QA.md) ใช้ทบทวนฟอร์มข้อมูลระยะที่ 1 ซึ่งยังใช้บัญชีและบทบาทจำลอง
