require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'rahasia_default';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Middleware Cek Login (Auth)
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Silakan login terlebih dahulu.' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Sesi tidak valid atau sudah berakhir.' });
  }
}

// Middleware Khusus Admin
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Akses ditolak. Khusus admin.' });
  }
  next();
}

// ==================== AUTH ====================
// Register Pelanggan
app.post('/api/auth/register', (req, res) => {
  const { name, email, phone, password } = req.body;
  if (!name || name.trim().length < 2) {
    return res.status(400).json({ message: 'Nama lengkap minimal 2 karakter.' });
  }
  if (!email || !email.includes('@')) {
    return res.status(400).json({ message: 'Email tidak valid.' });
  }
  if (!password || password.length < 6) {
    return res.status(400).json({ message: 'Password minimal 6 karakter.' });
  }

  const hashed = bcrypt.hashSync(password, 10);
  db.run(
    'INSERT INTO users (name, email, phone, password, role) VALUES (?, ?, ?, ?, ?)',
    [name.trim(), email.trim().toLowerCase(), phone || '', hashed, 'pelanggan'],
    function (err) {
      if (err) {
        if (err.message.includes('UNIQUE')) {
          return res.status(400).json({ message: 'Email sudah terdaftar.' });
        }
        return res.status(500).json({ message: 'Gagal mendaftarkan akun.' });
      }
      res.status(201).json({ message: 'Registrasi berhasil! Silakan login.' });
    }
  );
});

// Login (Pelanggan & Admin)
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ message: 'Email dan password wajib diisi.' });
  }

  db.get('SELECT * FROM users WHERE email = ?', [email.trim().toLowerCase()], (err, user) => {
    if (err || !user) {
      return res.status(401).json({ message: 'Email atau password salah.' });
    }
    const valid = bcrypt.compareSync(password, user.password);
    if (!valid) {
      return res.status(401).json({ message: 'Email atau password salah.' });
    }
    const token = jwt.sign(
      { id: user.id, name: user.name, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '1d' }
    );
    res.json({
      message: 'Login berhasil.',
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  });
});

// ==================== LAYANAN (CRUD + Soft Delete) ====================
// GET semua layanan aktif
app.get('/api/services', (req, res) => {
  db.all('SELECT * FROM services WHERE deleted_at IS NULL ORDER BY id ASC', [], (err, rows) => {
    if (err) return res.status(500).json({ message: 'Gagal memuat layanan.' });
    res.json(rows);
  });
});

// POST tambah layanan (Admin)
app.post('/api/services', authMiddleware, adminOnly, (req, res) => {
  const { name, price } = req.body;
  if (!name || name.trim().length < 3) {
    return res.status(400).json({ message: 'Nama layanan minimal 3 karakter.' });
  }
  if (!price || isNaN(price) || Number(price) <= 0) {
    return res.status(400).json({ message: 'Harga harus berupa angka lebih dari 0.' });
  }
  db.run(
    'INSERT INTO services (name, price) VALUES (?, ?)',
    [name.trim(), Number(price)],
    function (err) {
      if (err) return res.status(500).json({ message: 'Gagal menambah layanan.' });
      res.status(201).json({ id: this.lastID, name: name.trim(), price: Number(price) });
    }
  );
});

// PUT ubah layanan (Admin)
app.put('/api/services/:id', authMiddleware, adminOnly, (req, res) => {
  const { name, price } = req.body;
  if (!name || name.trim().length < 3) {
    return res.status(400).json({ message: 'Nama layanan minimal 3 karakter.' });
  }
  if (!price || isNaN(price) || Number(price) <= 0) {
    return res.status(400).json({ message: 'Harga harus berupa angka lebih dari 0.' });
  }
  db.run(
    'UPDATE services SET name = ?, price = ? WHERE id = ? AND deleted_at IS NULL',
    [name.trim(), Number(price), req.params.id],
    function (err) {
      if (err) return res.status(500).json({ message: 'Gagal memperbarui layanan.' });
      if (this.changes === 0) return res.status(404).json({ message: 'Layanan tidak ditemukan.' });
      res.json({ message: 'Layanan berhasil diperbarui.' });
    }
  );
});

// DELETE Soft Delete layanan (Admin)
app.delete('/api/services/:id', authMiddleware, adminOnly, (req, res) => {
  db.run(
    "UPDATE services SET deleted_at = datetime('now') WHERE id = ? AND deleted_at IS NULL",
    [req.params.id],
    function (err) {
      if (err) return res.status(500).json({ message: 'Gagal menghapus layanan.' });
      if (this.changes === 0) return res.status(404).json({ message: 'Layanan tidak ditemukan.' });
      res.json({ message: 'Layanan berhasil dihapus (soft delete).' });
    }
  );
});

// ==================== BOOKING & ANTREAN (CRUD + Soft Delete) ====================
// POST buat booking baru (Pelanggan)
app.post('/api/bookings', authMiddleware, (req, res) => {
  const { service_id, visit_date, visit_time } = req.body;
  if (!service_id || !visit_date || !visit_time) {
    return res.status(400).json({ message: 'Layanan, tanggal, dan waktu wajib dipilih.' });
  }

  db.get(
    'SELECT COUNT(*) as total FROM bookings WHERE visit_date = ?',
    [visit_date],
    (err, row) => {
      if (err) return res.status(500).json({ message: 'Gagal membuat nomor antrean.' });
      const nextNum = (row ? row.total : 0) + 1;
      const queue_number = `A-${String(nextNum).padStart(3, '0')}`;

      db.run(
        `INSERT INTO bookings (queue_number, user_id, service_id, visit_date, visit_time, status)
         VALUES (?, ?, ?, ?, ?, 'Menunggu')`,
        [queue_number, req.user.id, service_id, visit_date, visit_time],
        function (err2) {
          if (err2) return res.status(500).json({ message: 'Gagal menyimpan booking.' });
          res.status(201).json({
            id: this.lastID,
            queue_number,
            visit_date,
            visit_time,
            status: 'Menunggu',
            message: 'Booking berhasil!',
          });
        }
      );
    }
  );
});

// GET daftar booking (Admin: semua, Pelanggan: miliknya sendiri)
app.get('/api/bookings', authMiddleware, (req, res) => {
  const baseQuery = `
    SELECT b.id, b.queue_number, b.visit_date, b.visit_time, b.status,
           u.name as customer_name, u.email as customer_email,
           s.name as service_name, s.price as service_price
    FROM bookings b
    JOIN users u ON b.user_id = u.id
    JOIN services s ON b.service_id = s.id
    WHERE b.deleted_at IS NULL
  `;
  const sql =
    req.user.role === 'admin'
      ? baseQuery + ' ORDER BY b.id DESC'
      : baseQuery + ' AND b.user_id = ? ORDER BY b.id DESC';
  const params = req.user.role === 'admin' ? [] : [req.user.id];

  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ message: 'Gagal memuat data antrean.' });
    res.json(rows);
  });
});

// PATCH ubah status antrean (Admin)
app.patch('/api/bookings/:id/status', authMiddleware, adminOnly, (req, res) => {
  const { status } = req.body;
  const allowed = ['Menunggu', 'Diproses', 'Selesai'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ message: 'Status tidak valid.' });
  }
  db.run(
    'UPDATE bookings SET status = ? WHERE id = ? AND deleted_at IS NULL',
    [status, req.params.id],
    function (err) {
      if (err) return res.status(500).json({ message: 'Gagal memperbarui status.' });
      if (this.changes === 0) return res.status(404).json({ message: 'Data antrean tidak ditemukan.' });
      res.json({ message: `Status diubah menjadi ${status}.` });
    }
  );
});

// DELETE Soft Delete booking (Admin)
app.delete('/api/bookings/:id', authMiddleware, adminOnly, (req, res) => {
  db.run(
    "UPDATE bookings SET deleted_at = datetime('now') WHERE id = ? AND deleted_at IS NULL",
    [req.params.id],
    function (err) {
      if (err) return res.status(500).json({ message: 'Gagal menghapus antrean.' });
      if (this.changes === 0) return res.status(404).json({ message: 'Data antrean tidak ditemukan.' });
      res.json({ message: 'Data antrean dihapus (soft delete).' });
    }
  );
});

app.listen(PORT, () => {
  console.log(`AntreYuk Salon berjalan di http://localhost:${PORT}`);
});