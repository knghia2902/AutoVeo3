# AutoReals Flow Desktop Runner

Tool desktop điều khiển Google Flow thật để tạo ảnh hàng loạt.

## Chạy

```bash
npm run desktop
```

Lệnh này tự mở:

- Dashboard local: `http://localhost:4173`
- Google Flow trong Chrome thật, profile riêng: `.flow-chrome-profile`

## Cách dùng

1. Chạy `npm run desktop`.
2. Login Google Flow trong cửa sổ Google Chrome được mở ra.
3. Quay lại dashboard local.
4. Dán prompt, mỗi dòng là một ảnh.
5. Chọn tỉ lệ và số ảnh/job.
6. Bấm `Đồng bộ prompt`.
7. Bấm `Chạy ảnh kế tiếp trên Flow`.
8. Khi ảnh xong trong Flow, bấm `Đánh dấu ảnh đã xong`.

## Ghi chú

- Không dùng Gemini API.
- Không lấy hoặc lưu cookie Google.
- Session Flow được Chrome lưu trong profile riêng `.flow-chrome-profile`.
- Runner dùng Google Chrome thật qua remote debugging, không dùng browser automation profile mặc định.
- Nếu Google vẫn chặn login: tắt runner, xoá `.flow-chrome-profile`, chạy lại `npm run desktop`, rồi đăng nhập trong cửa sổ Google Chrome vừa mở.
