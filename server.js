/* Salon 15 - Ultimate Server (v2.0) */
const path = require('path');
const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'data.sqlite');

app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

app.get('/api/health', (req,res)=> res.json({ok:true, status:'UP'}));

const db = new sqlite3.Database(DB_FILE);
db.serialize(()=>{
  db.run(`CREATE TABLE IF NOT EXISTS employees ( id TEXT PRIMARY KEY, name TEXT UNIQUE, pass TEXT )`);
  db.all(`PRAGMA table_info(employees)`, (err, cols)=>{
    if (!err && cols && !cols.find(c=>c.name==='role')) {
      db.run(`ALTER TABLE employees ADD COLUMN role TEXT`, ()=>{});
    }
  });
  db.run(`CREATE TABLE IF NOT EXISTS services ( id TEXT PRIMARY KEY, service TEXT, amount REAL )`);
  db.run(`CREATE TABLE IF NOT EXISTS sales ( id TEXT PRIMARY KEY, date TEXT, service TEXT, amount REAL, emp TEXT, payment TEXT )`);
  db.run(`CREATE TABLE IF NOT EXISTS attendance (
    id TEXT PRIMARY KEY,
    emp TEXT,
    date TEXT,
    checkin TEXT,
    checkout TEXT
  )`);
});

function run(sql, params=[]) { return new Promise((resolve,reject)=> db.run(sql, params, function(err){ err?reject(err):resolve(this); })); }
function get(sql, params=[]) { return new Promise((resolve,reject)=> db.get(sql, params, (err,row)=> err?reject(err):resolve(row))); }
function all(sql, params=[]) { return new Promise((resolve,reject)=> db.all(sql, params, (err,rows)=> err?reject(err):resolve(rows))); }
function genId(){ return 'id-'+crypto.randomBytes(8).toString('hex'); }

async function seedIfNeeded(){
  const ec = await get(`SELECT COUNT(*) AS c FROM employees`);
  if(!ec || ec.c===0){
    for(const n of ["محمد","هشام","عطا","نادر","عبدالله"]) {
      await run(`INSERT INTO employees (id,name,pass,role) VALUES (?,?,?,?)`, [genId(), n, null, 'employee']);
    }
  } else {
    const rows = await all(`SELECT id, role FROM employees`);
    for (const r of rows) {
      if (!r.role) await run(`UPDATE employees SET role='employee' WHERE id=?`, [r.id]);
    }
  }
  const sc = await get(`SELECT COUNT(*) AS c FROM services`);
  if(!sc || sc.c===0){
    const services = [
      ["حلاقة الشعر",30],["حلاقة الشعر والذقن",50],["صبغة الشعر",30],["صبغة الذقن",20],
      ["ساونا الوجه",100],["قناع الوجه",30],["صنفرة الوجه",30],["حلاقة لحية مع تحديد",25],
      ["بروتين الشعر",150],["كرياتين الشعر",300],["حلاقة شعر ولحية",50]
    ];
    for(const [s,a] of services) await run(`INSERT INTO services (id,service,amount) VALUES (?,?,?)`, [genId(), s, a]);
  }
}

const sessions = new Map();
function authRequired(req,res,next){
  const hdr = req.headers['authorization']||'';
  const token = hdr.startsWith('Bearer ')? hdr.slice(7) : null;
  if(!token || !sessions.has(token)) return res.status(401).json({ok:false,error:'UNAUTHORIZED'});
  req.user = sessions.get(token); next();
}
function adminOnly(req,res,next){ if(req.user?.role!=='admin') return res.status(403).json({ok:false,error:'FORBIDDEN'}); next(); }

app.post('/api/login', async (req,res)=>{
  try{
    let {username, password} = req.body||{};
    username = (username||'').toString().trim();
    password = (password||'').toString().trim();
    const uLow = username.toLowerCase();
    if(uLow==='admin' && password==='admin'){
      const t = crypto.randomBytes(24).toString('hex'); sessions.set(t,{user:'admin',role:'admin'});
      return res.json({ok:true,user:'admin',role:'admin',token:t});
    }
    const emp = await get(`SELECT * FROM employees WHERE name=?`, [username]);
    if(emp && emp.pass && emp.pass === password){
      const t = crypto.randomBytes(24).toString('hex'); sessions.set(t,{user:emp.name,role:emp.role||'employee',empId:emp.id});
      return res.json({ok:true,user:emp.name,role:emp.role||'employee',token:t});
    }
    return res.status(401).json({ok:false,error:'INVALID_CREDENTIALS'});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});

app.get('/api/employees', authRequired, async (req,res)=>{
  try{ res.json({ok:true, data: await all(`SELECT id,name,role FROM employees ORDER BY name`) }); }
  catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.post('/api/employees', authRequired, adminOnly, async (req,res)=>{
  try{
    const {name,pass,role} = req.body||{};
    if(!name) return res.status(400).json({ok:false,error:'MISSING_NAME'});
    await run(`INSERT INTO employees (id,name,pass,role) VALUES (?,?,?,?)`, [genId(), name.trim(), (pass||'').trim()||null, (role==='admin'?'admin':'employee')]);
    res.json({ok:true});
  }catch(e){
    if(String(e.message).includes('UNIQUE')) return res.status(400).json({ok:false,error:'DUPLICATE_NAME'});
    res.status(500).json({ok:false,error:e.message});
  }
});
app.put('/api/employees/:id', authRequired, adminOnly, async (req,res)=>{
  try{
    const id = req.params.id;
    const cur = await get(`SELECT * FROM employees WHERE id=?`, [id]);
    if(!cur) return res.status(404).json({ok:false,error:'NOT_FOUND'});
    const {name,pass,role} = req.body||{};
    await run(`UPDATE employees SET name=?, pass=?, role=? WHERE id=?`,
      [ name?name.trim():cur.name, (pass===undefined?cur.pass:(pass?pass.trim():null)), (role?role:cur.role)||'employee', id ]);
    res.json({ok:true});
  }catch(e){
    if(String(e.message).includes('UNIQUE')) return res.status(400).json({ok:false,error:'DUPLICATE_NAME'});
    res.status(500).json({ok:false,error:e.message});
  }
});
app.delete('/api/employees/:id', authRequired, adminOnly, async (req,res)=>{
  try{
    const id = req.params.id;
    const cur = await get(`SELECT * FROM employees WHERE id=?`, [id]);
    if(!cur) return res.status(404).json({ok:false,error:'NOT_FOUND'});
    await run(`DELETE FROM employees WHERE id=?`, [id]);
    await run(`DELETE FROM attendance WHERE emp=?`, [cur.name]);
    await run(`DELETE FROM sales WHERE emp=?`, [cur.name]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});

app.get('/api/services', authRequired, async (req,res)=>{
  try{ res.json({ok:true, data: await all(`SELECT * FROM services ORDER BY service`) }); }
  catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.post('/api/services', authRequired, adminOnly, async (req,res)=>{
  try{
    const {service, amount} = req.body||{};
    if(!service || typeof amount!=='number') return res.status(400).json({ok:false,error:'MISSING_FIELDS'});
    await run(`INSERT INTO services (id,service,amount) VALUES (?,?,?)`, [genId(), service.trim(), amount]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.put('/api/services/:id', authRequired, adminOnly, async (req,res)=>{
  try{
    const id = req.params.id;
    const cur = await get(`SELECT * FROM services WHERE id=?`, [id]);
    if(!cur) return res.status(404).json({ok:false,error:'NOT_FOUND'});
    const {service, amount} = req.body||{};
    await run(`UPDATE services SET service=?, amount=? WHERE id=?`,
      [ service?service.trim():cur.service, (typeof amount==='number'?amount:cur.amount), id ]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});

app.get('/api/sales', authRequired, async (req,res)=>{
  try{
    const {from,to,emp} = req.query;
    const where=[], params=[];
    if(from){ where.push(`date >= ?`); params.push(from); }
    if(to){ where.push(`date <= ?`); params.push(to); }
    if(emp){ where.push(`emp = ?`); params.push(emp); }
    if(req.user.role!=='admin'){ where.push(`emp = ?`); params.push(req.user.user); }
    const rows = await all(`SELECT * FROM sales ${where.length?('WHERE '+where.join(' AND ')):''} ORDER BY date`, params);
    res.json({ok:true, data:rows});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.post('/api/sales', authRequired, async (req,res)=>{
  try{
    const {date, service_id, emp, payment} = req.body||{};
    if(!date || !service_id || !emp || !payment) return res.status(400).json({ok:false,error:'MISSING_FIELDS'});
    if(req.user.role!=='admin' && req.user.user!==emp) return res.status(403).json({ok:false,error:'FORBIDDEN'});
    const svc = await get(`SELECT * FROM services WHERE id=?`, [service_id]);
    if(!svc) return res.status(400).json({ok:false,error:'INVALID_SERVICE'});
    await run(`INSERT INTO sales (id,date,service,amount,emp,payment) VALUES (?,?,?,?,?,?)`,
      [genId(), date, svc.service, Number(svc.amount)||0, emp, (payment||'كاش').trim()]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.put('/api/sales/:id', authRequired, async (req,res)=>{
  try{
    const id=req.params.id;
    const sale=await get(`SELECT * FROM sales WHERE id=?`, [id]);
    if(!sale) return res.status(404).json({ok:false,error:'NOT_FOUND'});
    if(req.user.role!=='admin' && sale.emp!==req.user.user) return res.status(403).json({ok:false,error:'FORBIDDEN'});
    let {date, service_id, emp, payment, amount, service} = req.body||{};
    let svcName=sale.service, svcAmount=sale.amount;
    if(service_id){
      const svc = await get(`SELECT * FROM services WHERE id=?`, [service_id]);
      if(!svc) return res.status(400).json({ok:false,error:'INVALID_SERVICE'});
      svcName=svc.service; svcAmount=Number(svc.amount)||0;
    }
    if(typeof amount==='number') svcAmount=amount;
    if(service) svcName=service;
    await run(`UPDATE sales SET date=?, service=?, amount=?, emp=?, payment=? WHERE id=?`,
      [date||sale.date, svcName, svcAmount, emp||sale.emp, (payment||sale.payment).trim(), id]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.delete('/api/sales/:id', authRequired, async (req,res)=>{
  try{
    const id=req.params.id;
    const sale=await get(`SELECT * FROM sales WHERE id=?`, [id]);
    if(!sale) return res.status(404).json({ok:false,error:'NOT_FOUND'});
    if(req.user.role!=='admin' && sale.emp!==req.user.user) return res.status(403).json({ok:false,error:'FORBIDDEN'});
    await run(`DELETE FROM sales WHERE id=?`, [id]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});

async function getTodayAttendance(emp, date){
  return await get(`SELECT * FROM attendance WHERE emp=? AND date=? ORDER BY rowid DESC`, [emp, date]);
}
app.post('/api/attendance/checkin', authRequired, async (req,res)=>{
  try{
    const emp = req.user.user;
    const {date, timeISO} = req.body||{};
    if(!date) return res.status(400).json({ok:false,error:'MISSING_DATE'});
    const existing = await getTodayAttendance(emp, date);
    if(existing && existing.checkin && !existing.checkout){
      return res.status(400).json({ok:false,error:'ALREADY_CHECKED_IN'});
    }
    await run(`INSERT INTO attendance (id,emp,date,checkin,checkout) VALUES (?,?,?,?,?)`,
      [genId(), emp, date, timeISO||new Date().toISOString(), null]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.post('/api/attendance/checkout', authRequired, async (req,res)=>{
  try{
    const emp = req.user.user;
    const {date, timeISO} = req.body||{};
    if(!date) return res.status(400).json({ok:false,error:'MISSING_DATE'});
    const existing = await getTodayAttendance(emp, date);
    if(!existing || !existing.checkin) return res.status(400).json({ok:false,error:'NO_CHECKIN'});
    if(existing.checkout) return res.status(400).json({ok:false,error:'ALREADY_CHECKED_OUT'});
    await run(`UPDATE attendance SET checkout=? WHERE id=?`, [timeISO||new Date().toISOString(), existing.id]);
    res.json({ok:true});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});
app.get('/api/attendance', authRequired, async (req,res)=>{
  try{
    const {from,to,emp} = req.query;
    const where=[], params=[];
    if(from){ where.push(`date >= ?`); params.push(from); }
    if(to){ where.push(`date <= ?`); params.push(to); }
    if(emp){ where.push(`emp = ?`); params.push(emp); }
    if(req.user.role!=='admin'){ where.push(`emp = ?`); params.push(req.user.user); }
    const rows = await all(`SELECT * FROM attendance ${where.length?('WHERE '+where.join(' AND ')):''} ORDER BY date, checkin`, params);
    res.json({ok:true, data: rows});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});

app.get('/api/bootstrap', async (req,res)=>{
  try{
    const svc = await all(`SELECT * FROM services ORDER BY service`);
    const emp = await all(`SELECT id,name,role FROM employees ORDER BY name`);
    res.json({ok:true, services:svc, employees:emp});
  }catch(e){ res.status(500).json({ok:false,error:e.message}); }
});

app.listen(PORT, async ()=>{
  await seedIfNeeded();
  console.log(`Salon 15 server running at http://localhost:${PORT}`);
});
