import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Geliştirme sunucusu API çağrılarını Faz 3 FastAPI servisine yönlendirir.
// Böylece tarayıcıda CORS ile uğraşmak gerekmez ve üretim derlemesi göreli
// yollar kullanabilir.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      // Yüklenen ilan fotoğrafları backend'in statik klasöründen sunulur;
      // arayüz göreli `/uploads/...` yollarını kullandığı için bu yol da
      // geliştirme sunucusundan backend'e aktarılır.
      '/uploads': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
