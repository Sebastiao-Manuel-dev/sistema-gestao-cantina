# 🛒 Canteen Management System

> 🔗 **My GitHub:** https://github.com/Sebastiao-Manuel-dev
> 🔗 **Repository:** https://github.com/Sebastiao-Manuel-dev/sistema-gestao-cantina

## ✅ WHAT I ALREADY DID - ALL DONE

### 1. 🔐 Login / Authentication - Done
Login with JWT, route protection, secure session.

### 2. 🧑‍💼 Cashier / Sales - Done
Where the cashier sells. Search product, add to cart, choose payment method and finish sale.
> ✅ **Finish Sale already works - bug fixed.**

### 3. 👥 Employee Registration - Already Works, Bug Fixed
Register employees, define role (Admin / Cashier / Seller), and control who can access what.
> ✅ **Already works - bug fixed.**

### 4. 📦 Product Registration - Already Works, Bug Fixed
Register products with name, price, quantity and expiry date.
> ✅ **Already works - bug fixed.**

### 5. 🧾 Invoice History + Printing - Done and Working
List of all invoices. Click to see details of each sale, products sold and total value.
> ✅ **I already added for the system to print invoice in 50mm, 58mm and 80mm size.**
> The system does all this: chooses thermal printer size (50 / 58 / 80mm), prints invoice with canteen name, products, quantities, total, payment method, date and cashier name.

### 6. 🔐 Security and Privacy - Done and Working
User can change password, see login history and manage account security.

### 7. 💰 Financial Balance - Done and Working - COMPLETE
The system does all this in Financial Balance:
- 📦 **Total Products** - how many products in stock and total stock value
- 💰 **Profits** - total profit from all sales (sale - cost)
- 💸 **Owner Monthly Payment** - how much owner must receive per month
- 👑 **Owner Profit** - net profit that stays for the owner after expenses
- 📅 **Today's Sales** - total sold today, how many sales today
- 🗓️ **Month Sales** - total sold this month, comparison with last month
- 📈 **Money In, Money Out and Profit** - helps owner understand if business is growing

### 8. 📤 Stock Out - Done - COMPLETE
Register when products leave stock without a sale.
> ✅ **The system does all this:** Registers stock out AND who requested or took it.
> Fields: Product, Quantity, Reason (damaged / internal use / expired / other), Who Requested, Who Took / Delivered, Date and Time, Signature / Responsible.
> Ex: "Joao requested 5 sodas, Maria took them at 14:30 - reason: internal use"

### 9. ✅ Approve Accounts - Done
Admin panel to approve or reject new companies that want to use the system.

### 10. 🔔 Notifications - Done
Automatic alerts: low stock, new sale, client debt, product about to expire.

### 11. 👥 Employee Management Structure - Created
Employee management structure created, with list, search and access control by role.

---

## ⏳ WHAT'S MISSING - PENDING

### 🔴 Create Account - PENDING
**Status:** I did everything, only Create Account has error. I am doing validation test!

The structure already exists, the form and the route already exist, but when clicking "Create Account" it gives an error. I am doing validation test now.

---

## 🛠️ Tech Stack
- **Frontend:** Angular 17, TypeScript, HTML, CSS
- **Backend:** Node.js, Express
- **Database:** MySQL
- **Auth:** JWT

---

## 📥 How to Download

### Option 1 - Via GitHub
1. Open: https://github.com/Sebastiao-Manuel-dev/sistema-gestao-cantina
2. Click the green button **<> Code**
3. Click **Download ZIP**
4. Unzip the folder on your PC

### Option 2 - Via Terminal
```bash
git clone https://github.com/Sebastiao-Manuel-dev/sistema-gestao-cantina.git
cd sistema-gestao-cantina
