# Minh Quang Data Analytics Agent — Gói Deploy Trực Tiếp Lên Vercel

Thư mục này đã đóng gói gọn toàn bộ mã nguồn, giao diện tĩnh (`public/`) và dữ liệu gốc Đề 01 để đẩy thẳng lên GitHub / Vercel mà không cần chỉnh sửa thêm.

- Entrypoint FastAPI gốc: `app.py` (Vercel tự nhận diện `framework: fastapi`, **không dùng** `rewrites` cũ sang `/api/index.py` vốn gây lỗi `{"detail":"Not Found"}`).
- Giao diện tĩnh: `public/index.html`, `public/static/styles.css`, `public/static/app.js`.
- Cấu hình Vercel: `vercel.json` (Fluid Compute, `maxDuration: 60`).

## Cách 1: Đẩy thư mục này lên GitHub rồi bấm Deploy trên Vercel (Khuyên dùng)
Mở terminal **ngay trong thư mục `deploy_vercel/`** và chạy:

```bash
git init
git add .
git commit -m "Deploy Minh Quang Data Analytics Agent (DA301 De 01)"
git branch -M main
git remote add origin https://github.com/<TEN_TAI_KHOAN>/<TEN_REPO_MOI>.git
git push -u origin main
```

Sau đó vào [https://vercel.com/new](https://vercel.com/new) -> chọn repo vừa tạo -> **giữ nguyên mọi thiết lập mặc định (Root Directory = `.`)** -> bấm **Deploy**.

## Cách 2: Deploy trực tiếp từ máy bằng Vercel CLI (Không cần GitHub)
Mở terminal ngay trong thư mục `deploy_vercel/` và chạy:

```bash
npm install -g vercel
vercel login
vercel --prod
```

## Chạy thử cục bộ ngay trong thư mục này
```bash
pip install -r requirements.txt
python web/run_local.py
```
Mở trình duyệt tại `http://127.0.0.1:8000`.
