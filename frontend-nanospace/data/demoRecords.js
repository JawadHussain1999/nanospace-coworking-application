import { branchRevenue, customers, quotations, recentBookings } from './mockData';

const demoDate = '2026-10-23';

export const demoRecordsByPath = {
  '/agreements': [
    { id: 'AGR-1042', customer: 'Rahul Sharma', branch: 'Nanakramguda', date: '2026-10-01', amount: '₹1,08,000', status: 'ACTIVE' },
    { id: 'AGR-1041', customer: 'Mira Tech Pvt Ltd', branch: 'KPHB', date: '2026-09-15', amount: '₹2,70,000', status: 'SENT' },
  ],
  '/attendance': [
    { id: 'ATT-4201', name: 'Ayesha Khan', branch: 'Nanakramguda', date: demoDate, checkin: '09:02 AM', checkout: '06:05 PM', status: 'Present' },
    { id: 'ATT-4200', name: 'Imran Ali', branch: 'KPHB', date: demoDate, checkin: '09:18 AM', checkout: '—', status: 'Present' },
  ],
  '/bookings': recentBookings.map((booking) => ({
    ...booking,
    company_name: booking.customer === 'Mira Tech Pvt Ltd' ? booking.customer : '',
    customer_email: customers.find((customer) => customer.name === booking.customer)?.email || 'customer@example.com',
  })),
  '/branches': branchRevenue.map((branch, index) => ({
    id: `BR-${index + 1}`,
    name: branch.branch,
    code: ['KPHB', 'NKG', 'JH', 'KOK'][index],
    address: `${branch.branch}, Hyderabad, Telangana`,
    floorCount: index === 1 ? 9 : 3,
  })),
  '/complaints': [
    { id: 'TKT-2081', customer: 'Rahul Sharma', branch: 'Nanakramguda', issue: 'Meeting room display not working', date: demoDate, priority: 'MEDIUM', status: 'OPEN' },
    { id: 'TKT-2080', customer: 'Mira Tech Pvt Ltd', branch: 'KPHB', issue: 'Request for additional access cards', date: '2026-10-22', priority: 'LOW', status: 'IN_PROGRESS' },
  ],
  '/customers': customers.map((customer, index) => ({
    id: `CUST-${index + 1}`,
    ...customer,
    advance_amount: index === 0 ? 17000 : 0,
    phone: `+91 90000 0000${index + 1}`,
  })),
  '/employees': [
    { id: 'EMP-101', name: 'Ayesha Khan', email: 'employee@nanospace.in', branch: 'Nanakramguda', role: 'employee', status: 'Active' },
    { id: 'EMP-102', name: 'Imran Ali', email: 'imran@example.com', branch: 'KPHB', role: 'employee', status: 'Active' },
  ],
  '/finance': [
    { id: 'INV-3021', date: demoDate, due_date: '2026-10-30', customer: 'Rahul Sharma', branch: 'Nanakramguda', amount: '₹10,030', total_amount: 10030, paid_amount: 8500, status: 'PARTIALLY_PAID' },
    { id: 'INV-3020', date: '2026-10-22', due_date: '2026-10-29', customer: 'Mira Tech Pvt Ltd', branch: 'KPHB', amount: '₹45,000', total_amount: 45000, paid_amount: 45000, status: 'PAID' },
  ],
  '/leave': [
    { id: 'LEV-052', name: 'Ayesha Khan', branch: 'Nanakramguda', type: 'Casual leave', dates: '2026-11-12 – 2026-11-13', days: 2, status: 'Pending' },
    { id: 'LEV-051', name: 'Imran Ali', branch: 'KPHB', type: 'Sick leave', dates: '2026-10-19', days: 1, status: 'Approved' },
  ],
  '/payroll': [
    { id: 'PAY-1026', name: 'Ayesha Khan', branch: 'Nanakramguda', period: 'October 2026', amount: '₹42,000', date: '2026-10-31', status: 'Processed' },
    { id: 'PAY-1025', name: 'Imran Ali', branch: 'KPHB', period: 'October 2026', amount: '₹38,500', date: '2026-10-31', status: 'Processed' },
  ],
  '/quotations': quotations.map((quote) => ({
    ...quote,
    id: quote.id,
    amount: quote.amount,
  })),
  '/reminders': [
    { id: 'PAY-7821', payment_number: 'PAY-7821', customer: 'Rahul Sharma', payment_method: 'CASH', branch: 'Nanakramguda', booking_id: 'nanakramguda1048', due: demoDate, amount: '₹8,500', status: 'PAID' },
    { id: 'PAY-7820', payment_number: 'PAY-7820', customer: 'Mira Tech Pvt Ltd', payment_method: 'ONLINE', branch: 'KPHB', booking_id: 'kphb1047', due: demoDate, amount: '₹3,000', status: 'PENDING' },
  ],
  '/reports': [
    { id: 'RPT-1', report: 'Revenue', metric: '₹6,40,000', current: '₹6,40,000', branch: 'All branches', period: 'October 2026' },
    { id: 'RPT-2', report: 'Active bookings', metric: '24', current: '24', branch: 'All branches', period: 'October 2026' },
  ],
  '/analytics': [
    { id: 'ANA-1', metric: 'Monthly revenue', current: '₹6,40,000', previous: '₹5,90,000', change: '+8.5%' },
    { id: 'ANA-2', metric: 'Active bookings', current: '24', previous: '21', change: '+14.3%' },
  ],
  '/audit-logs': [
    { id: 'LOG-9082', createdAt: `${demoDate}T09:30:00`, actor: 'Jawad Hussain', action: 'Booking confirmed', entity: 'Booking NS-1048', branch: 'Nanakramguda' },
    { id: 'LOG-9081', createdAt: '2026-10-22T15:10:00', actor: 'Ayesha Khan', action: 'Customer added', entity: 'Rahul Sharma', branch: 'Nanakramguda' },
  ],
  '/expenses': [
    { id: 'EXP-6101', category: 'Housekeeping', branch: 'Nanakramguda', date: demoDate, amount: '₹12,500', status: 'APPROVED' },
    { id: 'EXP-6100', category: 'Office supplies', branch: 'KPHB', date: '2026-10-22', amount: '₹4,250', status: 'PENDING' },
  ],
};
