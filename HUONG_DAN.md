# App phiên dịch hội nghị, bản 0.1

App nghe người nói trong hội trường, chép lời, dịch sang các ngôn ngữ của phiên và hiện phụ đề trên màn chiếu và trên điện thoại đại biểu. Đây là bản chạy được đầu tiên, viết mới theo kế hoạch bản 4. Hệ thống NCH-AgentTranslate chỉ được dùng để tham khảo tính năng; repo đó không có giấy phép nên tôi không chép mã.

## App làm được gì

- Bàn điều khiển trên trình duyệt: chọn nguồn âm thanh, xem mức âm, chọn ngôn ngữ người nói hoặc để app tự nhận biết, bắt đầu, tạm dừng, kết thúc phiên. App tự cắt đoạn theo khoảng lặng rồi gửi lên máy chủ.
- Xem nguyên văn và bản dịch theo cột, độ trễ từng bước, nhà cung cấp đã dịch. Bấm vào ô để sửa nhanh, bản sửa hiện ngay trên mọi màn hình.
- Phát thử từ file âm thanh có sẵn, để chạy thử khi chưa có micro hội trường.
- Màn chiếu phụ đề: chữ lớn, chọn ngôn ngữ, số dòng, cỡ chữ, song ngữ, nền xanh để ghép hình livestream, dòng "Bản dịch máy, chỉ để tham khảo". Bấm phím C để mở bảng chỉnh, phím F để toàn màn hình.
- Trang đại biểu: quét mã QR, chọn ngôn ngữ, phụ đề cuộn, chỉnh cỡ chữ, hiện câu gốc nếu muốn, giữ màn hình sáng, tự nối lại khi mất sóng. Trên iPhone có thể thêm vào màn hình chính như một app.
- Nhiều nhà cung cấp: OpenAI, Gemini, Claude, DeepSeek, cổng trung gian như KingOfAPI, Ollama chạy trên máy. Chọn một bên nhận dạng giọng nói, một bên dịch chính và một bên dịch dự phòng; bên chính lỗi thì app tự chuyển sang bên dự phòng.
- Từ điển chuyên môn nhập từ Excel hoặc CSV. App đưa thuật ngữ vào bước nhận dạng làm gợi ý, bắt buộc model dịch dùng đúng từ chuẩn, rồi đánh dấu đoạn nào bản dịch chưa dùng từ chuẩn. Dịch giữa hai ngoại ngữ (ví dụ Anh sang Pháp) thì app nối qua bản tiếng Việt chung trong từ điển.
- Biên bản: xuất bản song ngữ dạng chữ và phụ đề SRT theo từng ngôn ngữ. Nếu bật lưu biên bản, nội dung được mã hóa và tự xóa sau số ngày đã đặt.

## Bảo mật

- Không có mật khẩu quản trị mặc định. App không chạy nếu chưa đặt PD_ADMIN_PASSWORD (ít nhất 10 ký tự). Sai mật khẩu 5 lần thì bị khóa 5 phút.
- Khóa API Mr. Thach tự dán vào trang Nhà cung cấp. Khóa được mã hóa AES-256-GCM trên máy chủ, không bao giờ gửi về trình duyệt, và bị che khỏi mọi thông báo lỗi.
- Điện thoại và trình duyệt không gọi thẳng dịch vụ AI; mọi lời gọi đi qua máy chủ. App không lưu âm thanh.
- Khóa mã hóa nằm ở file secret.key trong thư mục dữ liệu. Mất file này thì phải dán lại khóa API và không đọc được biên bản cũ, nên khi sao lưu hãy giữ cả thư mục dữ liệu.
- Cổng trung gian chỉ dùng cho bước dịch, và nội dung hội thảo sẽ đi qua máy chủ của bên trung gian. Không dùng cổng trung gian cho phiên có trình bày ca bệnh thật.

## Cách chạy

### Trên VPS có Docker (khuyến nghị)

Cần VPS Ubuntu có quyền root, khoảng 2 vCPU và 4 GB RAM, và một tên miền đã trỏ về IP của VPS.

1. Chép thư mục app_phiendich lên VPS.
2. Chạy `sudo bash deploy/cai-dat-ubuntu.sh`. Script cài Docker, hỏi tên miền và mật khẩu quản trị, rồi chạy app cùng Caddy. Caddy tự xin chứng chỉ HTTPS.
3. Mở https://tên-miền/admin để đăng nhập.

Laptop ở hội trường chỉ cần mở trang bàn điều khiển trên trình duyệt (Chrome hoặc Edge) và cắm sound card USB lấy tiếng từ bàn mixer. Laptop 8 GB RAM không card đồ họa là đủ.

Mật khẩu không nên chứa ký tự $ vì Docker có thể hiểu đó là biến.

### Trên laptop trong mạng nội bộ hội trường (không cần Docker)

Cần Python 3.11 trở lên. Trên Windows chạy `chay-tren-may.bat`, trên macOS chạy `./chay-tren-may.sh`. Script cài thư viện, hỏi mật khẩu quản trị lần đầu, rồi mở máy chủ ở cổng 8080.

Bàn điều khiển phải mở bằng http://localhost:8080 trên chính laptop đó, vì trình duyệt chỉ cho dùng micro trên localhost hoặc HTTPS. Điện thoại đại biểu vào cùng Wi-Fi, quét mã QR. Để mã QR trỏ đúng địa chỉ IP của laptop, đặt PD_PUBLIC_URL=http://IP-của-laptop:8080 trong file .env.

## Lần đầu sử dụng

1. Nhà cung cấp: chọn mẫu có sẵn, kiểm tra tên model theo trang của nhà cung cấp, dán khóa API, lưu, bấm Thử kết nối. Cần ít nhất một bên nhận dạng giọng nói (OpenAI) và một bên dịch.
2. Cài đặt: chọn bên nhận dạng, bên dịch chính, bên dịch dự phòng, tên đơn vị hiện trên màn chiếu.
3. Từ điển: nhập file theo mẫu tudien_mau.csv (các thuật ngữ trong file mẫu cần bác sĩ duyệt lại trước khi dùng thật). Dùng ô Gõ thử để xem một câu được dịch ra sao.
4. Phiên: đặt tên, chọn các ngôn ngữ của phiên, chuyên khoa, mô tả bối cảnh. In mã QR cho đại biểu.
5. Mở bàn điều khiển, mở màn chiếu trên màn phụ, bấm Bắt đầu dịch.

## Chế độ chạy trên máy (dự phòng)

Thêm nhà cung cấp kiểu "Whisper chạy trên máy" để nhận dạng và "Ollama trên máy" để dịch. Cần cài thêm thư viện faster-whisper và phần mềm Ollama; bản Docker không kèm sẵn. Trên laptop 8 GB RAM không card đồ họa, chỉ nên dùng Whisper cỡ small và model dịch nhỏ, chất lượng và tốc độ thấp hơn rõ so với chế độ qua mạng.

## Giới hạn của bản 0.1

- Đã chạy thử toàn bộ luồng với máy chủ AI giả lập (5 bài thử đạt, không gọi dịch vụ thật). Chưa thử với khóa thật và băng ghi hội thảo thật.
- Chưa thử các trang trên trình duyệt thật, chưa dựng thử ảnh Docker, chưa chạy thử script Windows, vì máy tôi làm việc không có trình duyệt, Docker và Windows.
- Tên model trong các mẫu lấy từ kế hoạch bản 4 \[CẦN KIỂM CHỨNG theo trang của từng nhà cung cấp\].
- Chưa có: chế độ hội thoại, xuất Word, nhập slide để gợi ý thuật ngữ, duyệt thuật ngữ nhiều người, nhiều tài khoản quản trị, máy chủ chuyển tiếp cho người xem từ xa.

## Chạy bài thử

```
python -m venv .venv
.venv/bin/pip install -r requirements.txt pytest
.venv/bin/python -m pytest tests -q
```

## Cấu trúc thư mục

| Đường dẫn | Nội dung |
| --- | --- |
| phiendich/main.py | Máy chủ web, các API và kết nối thời gian thực |
| phiendich/pipeline.py | Luồng nhận đoạn âm thanh, nhận dạng, dịch, phát tới người xem |
| phiendich/providers.py | Gọi OpenAI, kiểu Anthropic, Whisper trên máy |
| phiendich/glossary.py | Từ điển: nhập file, tìm thuật ngữ, kiểm tra bản dịch |
| phiendich/static | Các trang web: quản trị, bàn điều khiển, màn chiếu, đại biểu |
| deploy | Caddyfile và script cài lên VPS Ubuntu |
| tests | Bài thử với máy chủ AI giả lập |
