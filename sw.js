/* Service worker tối giản: chỉ để trình duyệt cho phép "Cài đặt ứng dụng".
   KHÔNG lưu cache dữ liệu nên điểm danh / điểm số luôn là bản mới nhất. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => { /* để trình duyệt tự tải qua mạng như bình thường */ });
