import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('../www/parser.js');
const S = require('../www/sms.js');
let fail = 0;
function check(address, body, exp) {
  const got = S.parse({ address, body, date: Date.UTC(2026, 10, 12, 10) });
  const ok = exp === null ? got === null : got && Object.entries(exp).every(([k, v]) => (k === 'provider' ? (got.provider && got.provider.id) : got[k]) === v);
  if (!ok) { fail++; console.log('FAIL', address, body, '\n  got', got && JSON.stringify({ ...got, provider: got.provider && got.provider.id, date: undefined })); }
  else console.log('ok  ', address, body.slice(0, 60));
}
// بنوك
check('CIB', 'Your CIB credit card ending with 4321 was charged for EGP 1,250.50 at CARREFOUR MAADI on 12/11/26 14:05. Available limit EGP 23,400.00', { kind: 'expense', amount: 1250.5, provider: 'cib', merchant: 'CARREFOUR MAADI' });
check('NBE', 'تم خصم مبلغ 500.00 جم من حسابكم رقم ***1234 لدى طلبات بتاريخ 12/11/2026 الرصيد المتاح 8,200.00 جم', { kind: 'expense', amount: 500, provider: 'nbe', balance: 8200, merchant: 'طلبات' });
check('BanqueMisr', 'تم إضافة مبلغ 15,000.00 جنيه إلى حسابكم رقم ***9988 مرتب شهر نوفمبر. رصيدكم الحالي 22,350.00 جنيه', { kind: 'income', amount: 15000, provider: 'misr', balance: 22350 });
check('QNB', 'Dear Customer, your account has been debited with EGP 2000.00 for ATM cash withdrawal at QNB ATM Nasr City. Avl Bal EGP 5,431.20', { kind: 'atm', amount: 2000, provider: 'qnb', balance: 5431.2 });
check('CIB', 'تم سحب نقدي بمبلغ 1000 جنيه من ماكينة الصراف الآلي باستخدام بطاقتك المنتهية بـ 4321', { kind: 'atm', amount: 1000 });
// انستاباي
check('InstaPay', 'You have received EGP 3,000.00 from AHMED MOHAMED via InstaPay. Ref: 123456789', { kind: 'income', amount: 3000, isTransfer: true, provider: 'instapay', merchant: 'AHMED MOHAMED' });
check('CIB', 'InstaPay: Transfer of EGP 750.00 to MONA ALI was successful. Ref 99887766', { kind: 'expense', amount: 750, isTransfer: true, merchant: 'MONA ALI' });
check('NBE', 'تم تحويل مبلغ 400 جنيه الى محمد احمد بنجاح عن طريق انستاباي', { kind: 'expense', amount: 400, isTransfer: true, merchant: 'محمد احمد' });
check('NBE', 'تم استلام تحويل لحظي بمبلغ 1,200 جنيه من سارة حسن على حسابك عبر انستاباي', { kind: 'income', amount: 1200, isTransfer: true });
// محافظ
check('VF-Cash', 'تم تحويل 200.00 جنيه لرقم 01012345678 بنجاح. رصيدك الحالي 1,300.00 جنيه. رقم العملية 12345', { kind: 'expense', amount: 200, provider: 'vodafone', isTransfer: true, balance: 1300 });
check('VF-Cash', 'تم استلام مبلغ 300 جنيه من رقم 01198765432 ، رصيدك الحالي 1600 جنيه', { kind: 'income', amount: 300, provider: 'vodafone', balance: 1600 });
check('Orange Cash', 'You received 250 EGP from 01276543210. Your Orange Cash balance is 900 EGP', { kind: 'income', amount: 250, provider: 'orange', balance: 900 });
check('OrangeMoney', 'تم دفع 150 جنيه لشحن رصيد 01212345678 بنجاح. رصيدك 750 جنيه', { kind: 'expense', amount: 150, provider: 'orange', balance: 750 });
check('etisalat', 'عزيزي العميل تم شراء بمبلغ 85 جنيه من اوبر باستخدام اتصالات كاش', { kind: 'expense', amount: 85, provider: 'etisalat' });
check('CIB', 'Refund of EGP 320.00 from AMAZON EG has been credited to your card ending 4321', { kind: 'income', amount: 320 });
// كروت الدفع المقدم: سحب من ماكينة بنك مصر برقم الكارت لازقة في الكلام
check('NBE', 'تم خصم 100 EGP من بطاقة الدفع المقدم رقم4678 عندBM KHARGA HOSPITAL      A يوم16/11/26 الساعة12:13 المتاح2469.05EGP  للمزيد اتصل ب ١٩٦٢٣', { kind: 'atm', amount: 100, card: '4678', balance: 2469.05, provider: 'nbe' });
check('AlAhly', 'تم خصم 100 EGP من بطاقة الدفع المقدم رقم7803 عندBM KHARGA HOSPITAL      A يوم16/11/26', { kind: 'atm', card: '7803', provider: 'nbe' });
check('', 'تم خصم 100 EGP من بطاقة الدفع المقدم رقم4678 عندBM KHARGA HOSPITAL      A يوم16/11/26 المتاح2469.05EGP للمزيد اتصل ب ١٩٦٢٣', { kind: 'atm', provider: 'nbe' });
check('NBE', 'تم خصم 350 EGP من بطاقة الدفع المقدم رقم4678 عندCARREFOUR KHARGA يوم16/11/26 الساعة12:13 المتاح2119.05EGP', { kind: 'expense', amount: 350, card: '4678', merchant: 'CARREFOUR KHARGA', balance: 2119.05 });
check('CIB', 'Your CIB credit card ending with 4321 was charged for EGP 50.00 at UBER', { card: '4321' });
check('AlAhly', 'تم خصم 300 EGP من بطاقة الدفع المقدم رقم7803 عندNBE ATM EL WADI      A يوم16/11/26 الساعة12:13 المتاح1200.00EGP', { kind: 'atm', card: '7803', merchant: 'NBE ATM EL WADI', balance: 1200 });
check('AlAhly', 'تم خصم 85 EGP من بطاقة الدفع المقدم رقم4678 عندTALABAT      A يوم16/11/26', { kind: 'expense', merchant: 'TALABAT' });
check('InstaPay', 'تم تحويل 500 جنيه من حسابك رقم ***4678 الى حساب ****9911 بنجاح عن طريق انستاباي', { kind: 'expense', card: '4678' });
check('InstaPay', 'Transfer of EGP 200 to ****5566 was successful via InstaPay', { kind: 'expense', card: null });
check('NBE', 'تم خصم 450 EGP من بطاقة الدفع المقدم رقم4678 عندFACEBK *ADS2X9 يوم11/12/26', { kind: 'expense', merchant: 'FACEBK *ADS2X9', card: '4678' });
// لازم تتجاهل
check('CIB', 'Your OTP for transaction of EGP 500 at NOON is 482913. Do not share it.', null);
check('Vodafone', 'استمتع بخصم 50% على باقات الانترنت! اتصل ب 888', null);
check('+201001234567', 'حولتلك 500 جنيه يا باشا', null);
check('NBE', 'رصيدك الحالي 4,500 جنيه', null);
const ci = (body, exp) => { const got = JSON.stringify(S.cardsIn(body)); if (got !== JSON.stringify(exp)) { fail++; console.log('FAIL cardsIn', body, got); } else console.log('ok   cardsIn', body.slice(0, 50)); };
ci('تم تحويل 500 EGP من بطاقة الدفع المقدم رقم7803 الى بطاقة رقم4678 بنجاح', [{ card: '7803', role: 'from' }, { card: '4678', role: 'to' }]);
ci('تم إضافة 500 EGP إلى بطاقتك رقم4678 من بطاقة رقم7803', [{ card: '4678', role: 'to' }, { card: '7803', role: 'from' }]);
ci('تم خصم 100 EGP من بطاقة الدفع المقدم رقم4678 عندBM KHARGA', [{ card: '4678', role: 'from' }]);
console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
