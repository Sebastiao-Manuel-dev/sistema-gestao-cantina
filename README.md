# 🍽️ Canteen Management System - Fullstack
> �📌 Pinned Project 
> 🚧 Under construction - Login and some pages are already working, others exist but have errors and I'm fixing them.

A complete sales management system with 10 modules, built with Angular 17 + Node.js + MySQL. Designed for small businesses to manage sales, stock, employees and finances in one place.

## ✨ What Already Works
- [x] Landing Page - Public presentation page
- [x] Login - Authentication with JWT, different access per account
- [x] Account Restriction - Each user only sees their own company data
- [x] Financial Balance - See total sales, expenses and profit
- [x] Security and Privacy - Change password, manage sessions
- [x] Invoice History - List of all past sales with details

## ⚠️ Already Exists But Has Errors - I'm Fixing
- [ ] Product Registration - Structure ready, error when saving
- [ ] Invoice History - Structure Ready, Missing Invoice Print for 50mm, 54mm, 80mm and Buttons
-  [ ] Checkout in POS - Structure ready, error when finishing sale

## 🚧 Not Done Yet / To Do
- [ ] Dashboard - Main overview with charts
- [ ] Employee Registration - Build the Structure
- [ ] Create Account - New user registration
- [ ] Stock Out - Register products leaving stock
- [ ] Approve Accounts - Admin approves new companies
- [ ] Notifications - Low stock alert, new sale alert, debt alert, expiring product alert

## 🧩 System Modules - Detailed Explanation

### 1. 📊 Dashboard - Not done yet
Main page after login. Will show total sales today, low stock products, and charts.

### 2. 🛒 POS (Point of Sale) - Exists, with error on checkout
Where the cashier sells. Search product, add to cart, choose payment method and finish sale. Error happens when clicking "Finish Sale".

### 3. 👥 Employee Management - Exists, with error
Register employees, define role (Admin / Cashier / Seller), and control who can access what.

### 4. 📦 Product Management - Exists, with error
Register products with name, price, quantity and expiry date. Error happens when saving new product.

### 5. 🧾 Invoice History - Works
List of all invoices. Click to see details of each sale, products sold and total value.

### 6. 🔐 Security and Privacy - Works
User can change password, see login history and manage account security.

### 7. 💰 Financial Balance - Works
Shows money in, money out and profit. Helps the owner understand if business is growing.

### 8. 📤 Stock Out - To do
Register when products leave stock without a sale, for example damaged products or internal use.

### 9. ✅ Approve Accounts - To do
Admin panel to approve or reject new companies that want to use the system.

### 10. 🔔 Notifications - To do
Automatic alerts: low stock, new sale, client debt, product about to expire.

## 🛠️ Tech Stack
- **Frontend:** Angular 17, TypeScript, HTML, CSS
- **Backend:** Node.js, Express
- **Database:** MySQL
- **Auth:** JWT

## 🚀 How to Run - 1 Command Only!
```bash
npm install
npm run dev
