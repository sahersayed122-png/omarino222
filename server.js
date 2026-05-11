const express = require('express');
const sqlite = require('better-sqlite3');
const path = require('path');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const bodyParser = require('body-parser');

const app = express();
const port = process.env.PORT || 3000;

// ✅ تم تغيير مسار قاعدة البيانات عشان تتحفظ على القرص الدائم
const dbPath = process.env.DB_PATH || './database.db';
const db = new sqlite(dbPath);
db.pragma('foreign_keys = ON');

app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

// ------------------- جداول قاعدة البيانات -------------------
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    avatarColor TEXT,
    avatar TEXT,
    isAdmin INTEGER DEFAULT 0,
    phone TEXT,
    gender TEXT,
    school TEXT,
    birthdate TEXT,
    bio TEXT,
    city TEXT
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sellerId INTEGER,
    name TEXT,
    price REAL,
    desc TEXT,
    mediaType TEXT,
    mediaDataURL TEXT,
    createdAt INTEGER,
    FOREIGN KEY(sellerId) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS follows (
    followerId INTEGER,
    followingId INTEGER,
    PRIMARY KEY (followerId, followingId),
    FOREIGN KEY(followerId) REFERENCES users(id),
    FOREIGN KEY(followingId) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS reactions (
    userId INTEGER,
    productId INTEGER,
    type TEXT,
    PRIMARY KEY (userId, productId),
    FOREIGN KEY(userId) REFERENCES users(id),
    FOREIGN KEY(productId) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS ratings (
    userId INTEGER,
    productId INTEGER,
    stars INTEGER,
    PRIMARY KEY (userId, productId),
    FOREIGN KEY(userId) REFERENCES users(id),
    FOREIGN KEY(productId) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER,
    productId INTEGER,
    text TEXT,
    createdAt INTEGER,
    FOREIGN KEY(userId) REFERENCES users(id),
    FOREIGN KEY(productId) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    senderId INTEGER,
    receiverId INTEGER,
    text TEXT,
    audioDataURL TEXT,
    replyToId INTEGER,
    isDeleted INTEGER DEFAULT 0,
    createdAt INTEGER,
    FOREIGN KEY(senderId) REFERENCES users(id),
    FOREIGN KEY(receiverId) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER,
    fromUserId INTEGER,
    type TEXT,
    productId INTEGER,
    messageId INTEGER,
    isRead INTEGER DEFAULT 0,
    createdAt INTEGER,
    FOREIGN KEY(userId) REFERENCES users(id),
    FOREIGN KEY(fromUserId) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS favorites (
    userId INTEGER,
    productId INTEGER,
    postId INTEGER,
    createdAt INTEGER,
    PRIMARY KEY (userId, productId, postId),
    FOREIGN KEY(userId) REFERENCES users(id),
    FOREIGN KEY(productId) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER,
    text TEXT,
    imageDataURL TEXT,
    createdAt INTEGER,
    FOREIGN KEY(userId) REFERENCES users(id)
  );
`);

// إضافة أعمدة مفقودة (للتحديث)
const addColumn = (table, column, type) => {
    try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type};`); } catch(e) {}
};
addColumn('users', 'avatar', 'TEXT');
addColumn('users', 'gender', 'TEXT');
addColumn('users', 'school', 'TEXT');
addColumn('users', 'birthdate', 'TEXT');
addColumn('users', 'bio', 'TEXT');
addColumn('users', 'city', 'TEXT');

// مدير افتراضي
const adminExists = db.prepare('SELECT * FROM users WHERE isAdmin = 1').get();
if (!adminExists) {
    const hashedPassword = bcrypt.hashSync('201024', 10);
    db.prepare('INSERT INTO users (username, password, avatarColor, isAdmin, phone) VALUES (?, ?, ?, ?, ?)').run(
        '⭐ المدير', hashedPassword, '#facc15', 1, ''
    );
}

// دالة إنشاء إشعار
function createNotification(fromUserId, userId, type, productId = null, messageId = null) {
    if (fromUserId === userId) return;
    db.prepare('INSERT INTO notifications (userId, fromUserId, type, productId, messageId, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run(
        userId, fromUserId, type, productId, messageId, Date.now()
    );
}

// ------------------- API -------------------

// تسجيل مستخدم جديد
app.post('/api/register', (req, res) => {
    const { username, password, avatarColor, phone, gender, school, birthdate, bio, city } = req.body;
    try {
        const hashedPassword = bcrypt.hashSync(password, 10);
        const result = db.prepare('INSERT INTO users (username, password, avatarColor, phone, gender, school, birthdate, bio, city) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
            username, hashedPassword, avatarColor || '#0a4d0a', phone || '', gender || '', school || '', birthdate || '', bio || '', city || ''
        );
        res.json({ success: true, userId: result.lastInsertRowid });
    } catch (e) {
        res.status(400).json({ success: false, message: 'Username already exists' });
    }
});

// تسجيل دخول
app.post('/api/login', (req, res) => {
    const { username, password, adminCode } = req.body;
    if (adminCode === '201024') {
        const admin = db.prepare('SELECT * FROM users WHERE isAdmin = 1').get();
        return res.json({ success: true, user: { id: admin.id, username: admin.username, avatarColor: admin.avatarColor, avatar: admin.avatar, isAdmin: 1, phone: admin.phone, gender: admin.gender, school: admin.school, birthdate: admin.birthdate, bio: admin.bio, city: admin.city } });
    }
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (user && bcrypt.compareSync(password, user.password)) {
        res.json({ success: true, user: { id: user.id, username: user.username, avatarColor: user.avatarColor, avatar: user.avatar, isAdmin: user.isAdmin, phone: user.phone, gender: user.gender, school: user.school, birthdate: user.birthdate, bio: user.bio, city: user.city } });
    } else {
        res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
});

// تحديث صورة المستخدم
app.put('/api/users/:id/avatar', (req, res) => {
    const { id } = req.params;
    const { avatar } = req.body;
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar, id);
    res.json({ success: true });
});

// تحديث رقم الهاتف
app.put('/api/users/:id/phone', (req, res) => {
    const { id } = req.params;
    const { phone } = req.body;
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone, id);
    res.json({ success: true });
});

// جلب جميع المستخدمين
app.get('/api/users', (req, res) => {
    const users = db.prepare('SELECT id, username, avatarColor, avatar, isAdmin, phone, gender, school, birthdate, bio, city FROM users').all();
    res.json(users);
});

// ------------------- المنتجات -------------------
app.get('/api/products', (req, res) => {
    const products = db.prepare('SELECT * FROM products ORDER BY createdAt DESC').all();
    products.forEach(p => {
        p.ratings = db.prepare('SELECT userId, stars FROM ratings WHERE productId = ?').all(p.id);
        p.comments = db.prepare('SELECT * FROM comments WHERE productId = ? ORDER BY createdAt ASC').all(p.id);
    });
    res.json(products);
});

app.post('/api/products', (req, res) => {
    const { sellerId, name, price, desc, mediaType, mediaDataURL } = req.body;
    if (!sellerId || !name || !price || !mediaDataURL) return res.status(400).json({ success: false, message: 'Missing required fields' });
    const result = db.prepare('INSERT INTO products (sellerId, name, price, desc, mediaType, mediaDataURL, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        sellerId, name, price, desc, mediaType, mediaDataURL, Date.now()
    );
    res.json({ success: true, productId: result.lastInsertRowid });
});

app.delete('/api/products/:id', (req, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    db.prepare('DELETE FROM reactions WHERE productId = ?').run(id);
    db.prepare('DELETE FROM ratings WHERE productId = ?').run(id);
    db.prepare('DELETE FROM comments WHERE productId = ?').run(id);
    db.prepare('DELETE FROM favorites WHERE productId = ?').run(id);
    res.json({ success: true });
});

// التفاعل (إعجاب / عدم إعجاب)
app.post('/api/products/:id/react', (req, res) => {
    const { id } = req.params;
    const { userId, type } = req.body;
    if (!userId || !type) return res.status(400).json({ success: false });
    const existing = db.prepare('SELECT * FROM reactions WHERE userId = ? AND productId = ?').get(userId, id);
    if (existing) {
        if (existing.type === type) {
            db.prepare('DELETE FROM reactions WHERE userId = ? AND productId = ?').run(userId, id);
        } else {
            db.prepare('UPDATE reactions SET type = ? WHERE userId = ? AND productId = ?').run(type, userId, id);
        }
    } else {
        db.prepare('INSERT INTO reactions (userId, productId, type) VALUES (?, ?, ?)').run(userId, id, type);
        const product = db.prepare('SELECT sellerId FROM products WHERE id = ?').get(id);
        if (product && product.sellerId !== userId) createNotification(userId, product.sellerId, 'reaction', id);
    }
    res.json({ success: true });
});

app.get('/api/reactions/:productId', (req, res) => {
    const reactions = db.prepare('SELECT * FROM reactions WHERE productId = ?').all(req.params.productId);
    res.json(reactions);
});

app.get('/api/reactions/all', (req, res) => {
    const all = db.prepare('SELECT * FROM reactions').all();
    res.json(all);
});

// تقييم المنتج
app.post('/api/products/:id/rate', (req, res) => {
    const { id } = req.params;
    const { userId, stars } = req.body;
    if (!userId || !stars) return res.status(400).json({ success: false });
    const existing = db.prepare('SELECT * FROM ratings WHERE userId = ? AND productId = ?').get(userId, id);
    if (existing) {
        db.prepare('UPDATE ratings SET stars = ? WHERE userId = ? AND productId = ?').run(stars, userId, id);
    } else {
        db.prepare('INSERT INTO ratings (userId, productId, stars) VALUES (?, ?, ?)').run(userId, id, stars);
    }
    res.json({ success: true });
});

// تعليق على منتج
app.post('/api/products/:id/comment', (req, res) => {
    const { id } = req.params;
    const { userId, text } = req.body;
    if (!userId || !text) return res.status(400).json({ success: false });
    db.prepare('INSERT INTO comments (userId, productId, text, createdAt) VALUES (?, ?, ?, ?)').run(userId, id, text, Date.now());
    const product = db.prepare('SELECT sellerId FROM products WHERE id = ?').get(id);
    if (product && product.sellerId !== userId) createNotification(userId, product.sellerId, 'comment', id);
    res.json({ success: true });
});

app.delete('/api/comments/:id', (req, res) => {
    db.prepare('DELETE FROM comments WHERE id = ?').run(req.params.id);
    res.json({ success: true });
});

// ------------------- المتابعات -------------------
app.get('/api/follows', (req, res) => {
    const follows = db.prepare('SELECT * FROM follows').all();
    res.json(follows);
});

app.post('/api/follow', (req, res) => {
    const { followerId, followingId } = req.body;
    if (!followerId || !followingId) return res.status(400).json({ success: false });
    const existing = db.prepare('SELECT * FROM follows WHERE followerId = ? AND followingId = ?').get(followerId, followingId);
    if (existing) {
        db.prepare('DELETE FROM follows WHERE followerId = ? AND followingId = ?').run(followerId, followingId);
        res.json({ success: true, removed: true });
    } else {
        db.prepare('INSERT INTO follows (followerId, followingId) VALUES (?, ?)').run(followerId, followingId);
        createNotification(followerId, followingId, 'follow');
        res.json({ success: true });
    }
});

// ------------------- المفضلة -------------------
app.get('/api/favorites/:userId', (req, res) => {
    const { userId } = req.params;
    const favorites = db.prepare('SELECT * FROM favorites WHERE userId = ?').all(userId);
    res.json(favorites);
});

app.post('/api/favorites', (req, res) => {
    const { userId, productId, postId } = req.body;
    if (!userId) return res.status(400).json({ success: false });
    // التحقق إذا كان موجوداً
    const existing = db.prepare('SELECT * FROM favorites WHERE userId = ? AND (productId = ? OR postId = ?)').get(userId, productId || null, postId || null);
    if (existing) {
        db.prepare('DELETE FROM favorites WHERE userId = ? AND (productId = ? OR postId = ?)').run(userId, productId || null, postId || null);
        res.json({ success: true, removed: true });
    } else {
        db.prepare('INSERT INTO favorites (userId, productId, postId, createdAt) VALUES (?, ?, ?, ?)').run(userId, productId || null, postId || null, Date.now());
        res.json({ success: true });
    }
});

// ------------------- المنشورات -------------------
app.get('/api/posts', (req, res) => {
    const posts = db.prepare('SELECT * FROM posts ORDER BY createdAt DESC').all();
    res.json(posts);
});

app.post('/api/posts', (req, res) => {
    const { userId, text, imageDataURL } = req.body;
    if (!userId || !text) return res.status(400).json({ success: false });
    const result = db.prepare('INSERT INTO posts (userId, text, imageDataURL, createdAt) VALUES (?, ?, ?, ?)').run(userId, text, imageDataURL || null, Date.now());
    res.json({ success: true, postId: result.lastInsertRowid });
});

app.delete('/api/posts/:id', (req, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM posts WHERE id = ?').run(id);
    db.prepare('DELETE FROM favorites WHERE postId = ?').run(id);
    res.json({ success: true });
});

// ------------------- المحادثات والرسائل -------------------
app.get('/api/conversations/:userId', (req, res) => {
    const { userId } = req.params;
    // جلب جميع المستخدمين الذين لديهم رسائل متبادلة مع userId
    const conversations = db.prepare(`
        SELECT DISTINCT 
            CASE WHEN senderId = ? THEN receiverId ELSE senderId END as otherUserId,
            (SELECT username FROM users WHERE id = otherUserId) as username,
            (SELECT text FROM messages WHERE (senderId = ? AND receiverId = otherUserId) OR (senderId = otherUserId AND receiverId = ?) ORDER BY createdAt DESC LIMIT 1) as lastMessage
        FROM messages
        WHERE senderId = ? OR receiverId = ?
    `).all(userId, userId, userId, userId, userId);
    res.json(conversations);
});

app.get('/api/messages/:userId1/:userId2', (req, res) => {
    const { userId1, userId2 } = req.params;
    const messages = db.prepare(`
        SELECT * FROM messages 
        WHERE ((senderId = ? AND receiverId = ?) OR (senderId = ? AND receiverId = ?))
        ORDER BY createdAt ASC
    `).all(userId1, userId2, userId2, userId1);
    res.json(messages.filter(m => !m.isDeleted));
});

app.post('/api/messages', (req, res) => {
    const { senderId, receiverId, text, audioDataURL, replyToId } = req.body;
    if (!senderId || !receiverId || (!text && !audioDataURL)) return res.status(400).json({ success: false, message: 'Missing required fields' });
    const result = db.prepare('INSERT INTO messages (senderId, receiverId, text, audioDataURL, replyToId, createdAt) VALUES (?, ?, ?, ?, ?, ?)').run(
        senderId, receiverId, text || '', audioDataURL || null, replyToId || null, Date.now()
    );
    createNotification(senderId, receiverId, 'message', null, result.lastInsertRowid);
    res.json({ success: true, messageId: result.lastInsertRowid });
});

app.delete('/api/messages/:id', (req, res) => {
    const { id } = req.params;
    const { userId } = req.body;
    db.prepare('UPDATE messages SET isDeleted = 1 WHERE id = ? AND senderId = ?').run(id, userId);
    res.json({ success: true });
});

// ------------------- الإشعارات -------------------
app.get('/api/notifications/:userId', (req, res) => {
    const { userId } = req.params;
    const notifications = db.prepare('SELECT * FROM notifications WHERE userId = ? ORDER BY createdAt DESC').all(userId);
    res.json(notifications);
});

app.put('/api/notifications/:id/read', (req, res) => {
    const { id } = req.params;
    db.prepare('UPDATE notifications SET isRead = 1 WHERE id = ?').run(id);
    res.json({ success: true });
});

app.post('/api/notifications', (req, res) => {
    const { userId, fromUserId, type, productId, messageId } = req.body;
    if (fromUserId === userId) return res.json({ success: false });
    createNotification(fromUserId, userId, type, productId, messageId);
    res.json({ success: true });
});

// ✅ نقطة فحص الصحة (Render يحتاجها)
app.get('/health', (req, res) => res.send('OK'));

// ------------------- تشغيل السيرفر -------------------
app.listen(port, () => {
    console.log(`🚀 Server running at http://localhost:${port}`);
});