const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const path = require('path');

const dbPath = path.join(__dirname, '../antreyuk.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Gagal koneksi database:', err.message);
  } else {
    console.log('Database SQLite terhubung.');
  }
});

db.serialize(() => {
  // 1. Tabel Users (Pelanggan & Admin)
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password TEXT NOT NULL,
      role TEXT DEFAULT 'pelanggan',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 2. Tabel Services (Layanan Salon + Soft Delete)
  db.run(`
    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      deleted_at DATETIME DEFAULT NULL
    )
  `);

  // 3. Tabel Bookings (Antrean + Soft Delete)
  db.run(`
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      queue_number TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,
      visit_date TEXT NOT NULL,
      visit_time TEXT NOT NULL,
      status TEXT DEFAULT 'Menunggu',
      deleted_at DATETIME DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (service_id) REFERENCES services(id)
    )
  `);

  // Seed akun Admin dari .env
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@antreyuk.com';
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
  db.get('SELECT id FROM users WHERE email = ?', [adminEmail], (err, row) => {
    if (!row) {
      const hashed = bcrypt.hashSync(adminPassword, 10);
      db.run(
        'INSERT INTO users (name, email, phone, password, role) VALUES (?, ?, ?, ?, ?)',
        ['Admin AntreYuk', adminEmail, '08123456789', hashed, 'admin']
      );
      console.log('Akun admin default dibuat:', adminEmail);
    }
  });

  // Seed layanan awal sesuai proposal
  db.get('SELECT COUNT(*) as count FROM services', (err, row) => {
    if (row && row.count === 0) {
      const stmt = db.prepare('INSERT INTO services (name, price) VALUES (?, ?)');
      stmt.run('Potong Rambut', 50000);
      stmt.run('Hair Styling', 75000);
      stmt.run('Hair Treatment', 100000);
      stmt.run('Facial', 100000);
      stmt.finalize();
      console.log('Data layanan awal berhasil ditambahkan.');
    }
  });
});

module.exports = db;