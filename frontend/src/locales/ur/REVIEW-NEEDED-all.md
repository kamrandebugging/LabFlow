# REVIEW-NEEDED: recent Urdu strings in one place

Owner (native speaker) reviews this list. **Nothing here has been reviewed yet.**

Each entry is the English, with the Urdu under it. `{{name}}` and similar are filled in by the app and must stay as they are. Quote the number to change one.

Older strings keep their own lists in the other `REVIEW-NEEDED-*.md` files.

## Please check these first

- **Referred by** = ریفر کرنے والا. Confirm that the counter would say this.
- **Walk-in / Self** = براہ راست / خود. Meant for a patient who came without a referral.
- **In / Out** on Day Close = آمد / اخراج. Money in and money out of the drawer.
- **Net total** = خالص کل.
- **Refund** is ریفنڈ in one new sentence, because رقم واپسی next to واپس read badly. The glossary says رقم واپسی.
- **Invoice** is بل here, as in the glossary, but some older strings say انوائس.

## A. Labels that showed only question marks

43 labels, rewritten on 24 Dec 2026. The first Urdu was never saved in git, so these are new translations.

### Invoices list

1. Day Close  
   دن کا اختتام

### New invoice

2. Referred by  
   ریفر کرنے والا

3. Walk-in / Self  
   براہ راست / خود

4. The discount reason must name the referral partner ({{name}}).  
   رعایت کی وجہ میں ریفرل پارٹنر ({{name}}) کا نام لکھنا لازمی ہے۔

### Invoice details

5. Credit note voided  
   کریڈٹ نوٹ منسوخ ہوا

6. Referred by  
   ریفر کرنے والا

7. Walk-in / Self  
   براہ راست / خود

8. Referral partner  
   ریفرل پارٹنر

9. Reversal method  
   واپسی کا طریقہ

10. Voided  
    منسوخ شدہ

11. Void credit note  
    کریڈٹ نوٹ منسوخ کریں

12. Void reason  
    منسوخی کی وجہ

13. Why is this credit note erroneous?  
    یہ کریڈٹ نوٹ غلط کیوں ہے؟

14. This credit note was voided and no longer counts toward revenue.  
    یہ کریڈٹ نوٹ منسوخ ہو چکا ہے اور اب آمدنی میں شمار نہیں ہوتا۔

15. Confirm void  
    منسوخی کی تصدیق کریں

16. This invoice was fully reversed by a credit note; payments and refunds are closed.  
    یہ بل کریڈٹ نوٹ کے ذریعے مکمل طور پر واپس ہو چکا ہے؛ ادائیگی اور رقم واپسی بند ہے۔

17. This invoice's credit note was voided. Only a refund can reverse money now.  
    اس بل کا کریڈٹ نوٹ منسوخ ہو چکا ہے۔ اب رقم صرف ریفنڈ کے ذریعے واپس ہو سکتی ہے۔

### Day Close

18. Date  
    تاریخ

19. Branch  
    برانچ

20. Closed  
    بند

21. Totals by payment method  
    ادائیگی کے طریقے کے مطابق کل

22. Method  
    طریقہ

23. In  
    آمد

24. Out  
    اخراج

25. Net  
    خالص

26. Invoices  
    بل

27. Discount given  
    دی گئی رعایت

28. Credit notes  
    کریڈٹ نوٹ

29. Net total  
    خالص کل

30. Expected cash  
    متوقع نقد رقم

31. Counted cash  
    گنی ہوئی نقد رقم

32. Difference  
    فرق

33. Difference note  
    فرق کا نوٹ

34. Explain why the counted cash differs  
    گنی ہوئی رقم میں فرق کی وجہ بیان کریں

35. Cash counted in the drawer  
    دراز میں گنی ہوئی نقد رقم

36. Cash reconciliation  
    نقد رقم کی مطابقت

37. Closed day  
    بند کیا گیا دن

38. Closed by {{name}} at {{time}}  
    {{name}} نے {{time}} پر بند کیا

39. Unknown user  
    نامعلوم صارف

40. Loading day totals...  
    دن کا حساب لوڈ ہو رہا ہے...

41. No payments recorded for this day.  
    اس دن کوئی ادائیگی درج نہیں ہوئی۔

### Register patient

42. Referred by  
    ریفر کرنے والا

43. Walk-in / Self  
    براہ راست / خود

## B. Recent dashboard and screen work (PR #95)

Added or changed on this branch.

### Error messages (any screen)

44. This day is already closed for the branch. Record the money on the next open day.  
    اس برانچ کا یہ دن بند ہو چکا ہے۔ رقم اگلے کھلے دن میں درج کریں۔

45. This day is not closed yet, so it cannot be reopened.  
    یہ دن ابھی بند نہیں ہوا، اس لیے دوبارہ نہیں کھولا جا سکتا۔

46. Enter the counted amount for every payment method used today.  
    آج استعمال ہونے والے ہر طریقۂ ادائیگی کی گنی ہوئی رقم درج کریں۔

47. Enter a reason to continue.  
    جاری رکھنے کے لیے وجہ درج کریں۔

48. The discount is locked because a payment was recorded or the invoice is closed.  
    ڈسکاؤنٹ مقفل ہے کیونکہ ادائیگی درج ہو چکی ہے یا انوائس بند ہے۔

49. This invoice already has a credit note.  
    اس انوائس پر پہلے ہی کریڈٹ نوٹ موجود ہے۔

50. This invoice already has a refund, so a credit note cannot be issued.  
    اس انوائس پر رقم واپس ہو چکی ہے، اس لیے کریڈٹ نوٹ جاری نہیں ہو سکتا۔

51. This invoice has an active credit note, so a refund cannot be recorded.  
    اس انوائس پر کریڈٹ نوٹ فعال ہے، اس لیے رقم کی واپسی درج نہیں ہو سکتی۔

52. The amount is more than was paid by this method. Choose the method the patient paid with.  
    رقم اس طریقے سے ہونے والی ادائیگی سے زیادہ ہے۔ وہی طریقہ منتخب کریں جس سے مریض نے ادائیگی کی تھی۔

53. A result on this invoice is already approved, so a credit note cannot be issued.  
    اس انوائس کا نتیجہ منظور ہو چکا ہے، اس لیے کریڈٹ نوٹ جاری نہیں ہو سکتا۔

54. Samples for this invoice are already collected, so a credit note cannot be issued.  
    اس انوائس کے سیمپل لیے جا چکے ہیں، اس لیے کریڈٹ نوٹ جاری نہیں ہو سکتا۔

55. This referral partner is not active. Choose another partner.  
    یہ ریفرل پارٹنر فعال نہیں ہے۔ کوئی اور پارٹنر منتخب کریں۔

56. Choose a referral partner first.  
    پہلے ریفرل پارٹنر منتخب کریں۔

57. Add at least one test to the panel.  
    پینل میں کم از کم ایک ٹیسٹ شامل کریں۔

58. The panel includes an inactive test. Remove it or activate it first.  
    پینل میں ایک غیر فعال ٹیسٹ شامل ہے۔ اسے ہٹائیں یا پہلے فعال کریں۔

59. The start date cannot be in the past.  
    شروع ہونے کی تاریخ ماضی میں نہیں ہو سکتی۔

60. This overlaps an existing range for the same age and sex.  
    یہ اسی عمر اور جنس کی موجودہ رینج سے ٹکراتی ہے۔

61. This link or code is no longer valid. Ask for a new one.  
    یہ لنک یا کوڈ اب درست نہیں۔ نیا حاصل کریں۔

62. Set a password first.  
    پہلے پاس ورڈ سیٹ کریں۔

63. This account already has an authenticator. Ask for a two-factor reset to replace it.  
    اس اکاؤنٹ پر پہلے ہی authenticator موجود ہے۔ بدلنے کے لیے 2FA ری سیٹ کروائیں۔

64. This patient still has unpaid invoices. Settle or cancel them first.  
    اس مریض کے انوائس ابھی ادا نہیں ہوئے۔ پہلے انہیں ادا یا منسوخ کریں۔

65. Enter the reference number for this payment method.  
    اس طریقۂ ادائیگی کا ریفرنس نمبر درج کریں۔

66. The report file is missing from storage. Contact support to restore it.  
    رپورٹ کی فائل اسٹوریج میں موجود نہیں۔ اسے بحال کرانے کے لیے سپورٹ سے رابطہ کریں۔

### Top bar

67. Lab workspace  
    لیب ورک اسپیس

68. Offline  
    آف لائن

69. Breadcrumb  
    صفحے کا راستہ

70. {{count}} result waiting for approval  
    {{count}} نتیجہ منظوری کا منتظر

71. {{count}} results waiting for approval  
    {{count}} نتائج منظوری کے منتظر

72. {{count}} open exception  
    {{count}} کھلی استثناء

73. {{count}} open exceptions  
    {{count}} کھلی استثناءات

74. {{count}} draft settlement  
    {{count}} ڈرافٹ تصفیہ

75. {{count}} draft settlements  
    {{count}} ڈرافٹ تصفیے

76. New invoice  
    نیا بل

### Home dashboards

77. Samples could not be loaded. Refresh the page to try again.  
    نمونے لوڈ نہیں ہو سکے۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

78. Exceptions could not be loaded. Refresh the page to try again.  
    استثناءات لوڈ نہیں ہو سکیں۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

79. Patients could not be loaded. Refresh the page to try again.  
    مریض لوڈ نہیں ہو سکے۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

80. Invoices could not be loaded. Refresh the page to try again.  
    بل لوڈ نہیں ہو سکے۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

81. The worklist could not be loaded. Refresh the page to try again.  
    ورک لسٹ لوڈ نہیں ہو سکی۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

82. Results could not be loaded. Refresh the page to try again.  
    نتائج لوڈ نہیں ہو سکے۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

83. Approvals could not be loaded. Refresh the page to try again.  
    منظوریاں لوڈ نہیں ہو سکیں۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

84. Settlements could not be loaded. Refresh the page to try again.  
    تصفیے لوڈ نہیں ہو سکے۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

85. Check history could not be loaded. Refresh the page to try again.  
    ٹیسٹوں کا ریکارڈ لوڈ نہیں ہو سکا۔ دوبارہ کوشش کے لیے صفحہ ریفریش کریں۔

86. Loading settlements…  
    تصفیے لوڈ ہو رہے ہیں…

87. Loading check history…  
    ٹیسٹوں کا ریکارڈ لوڈ ہو رہا ہے…

88. Collect a sample  
    نمونہ لیں

89. Accession  
    نمونہ نمبر

90. Patients registered today, newest first  
    آج رجسٹرڈ مریض، نئے پہلے

91. {{count}} late sample transfer  
    {{count}} نمونہ دیر سے منتقل ہوا

92. {{count}} late sample transfers  
    {{count}} نمونے دیر سے منتقل ہوئے

93. {{count}} failed report delivery  
    {{count}} رپورٹ کی ترسیل ناکام ہوئی

94. {{count}} failed report deliveries  
    {{count}} رپورٹس کی ترسیل ناکام ہوئی

95. {{count}} critical result not acknowledged  
    {{count}} critical نتیجہ غیر تصدیق شدہ

96. {{count}} critical results not acknowledged  
    {{count}} critical نتائج غیر تصدیق شدہ

97. {{count}} report that could not be generated  
    {{count}} رپورٹ تیار نہیں ہو سکی

98. {{count}} reports that could not be generated  
    {{count}} رپورٹس تیار نہیں ہو سکیں

99. {{count}} stuck sample  
    {{count}} نمونہ اٹکا ہوا

100.  {{count}} stuck samples  
      {{count}} نمونے اٹکے ہوئے

101.  Every sample in your branches, by its current status  
      آپ کی برانچوں کے تمام نمونے، موجودہ حیثیت کے مطابق

102.  Registered in your branches today  
      آج آپ کی برانچوں میں رجسٹرڈ

103.  Registered in your branches today  
      آج آپ کی برانچوں میں رجسٹرڈ

104.  Billed today, less refunds. Not cash collected.  
      آج کا بل، ریفنڈ نکال کر۔ یہ نقد وصولی نہیں۔

105.  Waiting for a Pathologist or the Owner  
      پیتھالوجسٹ یا مالک کے منتظر

106.  Open across the lab  
      پوری لیب میں کھلی

107.  Collected, not yet received by the lab  
      لیے گئے، لیب کو ابھی موصول نہیں ہوئے

108.  Ordered tests with no sample yet  
      وہ ٹیسٹ جن کا نمونہ ابھی نہیں لیا گیا

109.  Collected, received, in process or rejected  
      لیے گئے، موصول، زیر عمل یا مسترد

110.  Collected, not yet received by the lab  
      لیے گئے، لیب کو ابھی موصول نہیں ہوئے

111.  Received or in process on the bench  
      بینچ پر موصول یا زیر عمل

112.  Entered and waiting for verification  
      درج شدہ، تصدیق کے منتظر

113.  Entered results waiting for your decision  
      آپ کے فیصلے کے منتظر درج شدہ نتائج

114.  Critical results in the queue  
      قطار میں موجود critical نتائج

115.  Other results in the queue  
      قطار میں موجود باقی نتائج

116.  Approved by any approver today  
      آج کسی بھی منظور کنندہ کے منظور کردہ

117.  Invoices today  
      آج کے بل

118.  Invoiced today  
      آج بل کی گئی رقم

119.  Collected today  
      آج کی وصولی

120.  Results waiting for your decision  
      آپ کے فیصلے کے منتظر نتائج

121.  Partner settlements waiting for approval  
      منظوری کے منتظر پارٹنر تصفیے

122.  Welcome back, {{name}}  
      خوش آمدید، {{name}}

123.  Start a check  
      ٹیسٹ شروع کریں

124.  Reports  
      رپورٹس

125.  Not counting cancelled invoices  
      منسوخ شدہ بل شامل نہیں

126.  Total of today’s invoices, all branches  
      تمام برانچوں کے آج کے بلوں کا مجموعہ

127.  Paid so far on today’s invoices  
      آج کے بلوں پر اب تک ادا شدہ

128.  draft waiting for review  
      ڈرافٹ جائزے کا منتظر

129.  drafts waiting for review  
      ڈرافٹ جائزے کے منتظر

130.  Things that need someone’s attention  
      وہ امور جن پر توجہ درکار ہے

131.  Channel breakdown  
      چینل کے مطابق ترسیل

132.  Report deliveries by WhatsApp, email and SMS  
      واٹس ایپ، ای میل اور ایس ایم ایس سے رپورٹس کی ترسیل

133.  Delivery counts by channel are not collected yet, so there is nothing to show here.  
      چینل کے مطابق ترسیل کی گنتی ابھی جمع نہیں کی جاتی، اس لیے یہاں دکھانے کو کچھ نہیں۔

134.  Turnaround time by hour  
      گھنٹے کے مطابق تکمیل کا وقت

135.  From sample receipt to result, by hour of the day  
      نمونہ موصول ہونے سے نتیجے تک، دن کے گھنٹوں کے مطابق

136.  Hourly turnaround is not collected yet, so there is nothing to show here.  
      گھنٹے کے مطابق تکمیل کا وقت ابھی جمع نہیں کیا جاتا، اس لیے یہاں دکھانے کو کچھ نہیں۔

137.  overview of your branches  
      آپ کی برانچوں کا جائزہ

138.  Open items across the lab  
      پوری لیب میں کھلے امور

139.  What you can do here  
      آپ یہاں کیا کر سکتے ہیں

140.  Clinical and financial decisions stay with their roles  
      کلینیکل اور مالی فیصلے متعلقہ کرداروں کے پاس رہتے ہیں

141.  Oldest sample first  
      سب سے پرانا نمونہ پہلے

142.  Entered results flagged critical  
      درج شدہ نتائج جو critical قرار پائے

143.  What you can do here  
      آپ یہاں کیا کر سکتے ہیں

144.  Critical first, then the longest wait  
      پہلے critical، پھر سب سے زیادہ انتظار

145.  Newest approval first  
      سب سے نئی منظوری پہلے

146.  What you can do here  
      آپ یہاں کیا کر سکتے ہیں

147.  Only a Pathologist or the Owner can approve results.  
      نتائج کی منظوری صرف پیتھالوجسٹ یا مالک دے سکتا ہے۔

148.  Only the Owner can edit the catalog and prices.  
      کیٹلاگ اور قیمتوں میں ترمیم صرف مالک کر سکتا ہے۔

149.  Only the Owner can change partners and the share ledger.  
      پارٹنرز اور حصہ لیجر میں تبدیلی صرف مالک کر سکتا ہے۔

150.  Billing, payments, settlements and the partner ledger are not part of this role.  
      بلنگ، ادائیگیاں، تصفیے اور پارٹنر لیجر اس کردار کا حصہ نہیں۔

151.  Urgent  
      فوری

152.  Not available yet  
      ابھی دستیاب نہیں

153.  today so far  
      آج اب تک

154.  {{count}} critical  
      {{count}} critical

155.  {{count}} critical  
      {{count}} critical

156.  {{count}} routine  
      {{count}} روٹین

157.  {{count}} routine  
      {{count}} روٹین

158.  Review queue  
      جائزے کی قطار

159.  Results waiting for approval  
      منظوری کے منتظر نتائج

160.  Next up  
      اگلے نتائج

161.  Critical first, then the longest wait  
      پہلے critical، پھر سب سے زیادہ انتظار

162.  The review queue is clear. No results are waiting for approval.  
      جائزے کی قطار خالی ہے۔ کوئی نتیجہ منظوری کا منتظر نہیں۔

163.  Review  
      جائزہ لیں

164.  Checks per day  
      روزانہ ٹیسٹ

165.  Every test result, by the day it was entered  
      ہر ٹیسٹ کا نتیجہ، اندراج کے دن کے مطابق

166.  Date range  
      تاریخ کی حد

167.  {{count}} day  
      {{count}} دن

168.  {{count}} days  
      {{count}} دن

169.  {{count}} check  
      {{count}} ٹیسٹ

170.  {{count}} checks  
      {{count}} ٹیسٹ

171.  1 tile = {{count}} check  
      1 خانہ = {{count}} ٹیسٹ

172.  1 tile = up to {{count}} checks  
      1 خانہ = {{count}} ٹیسٹ تک

173.  Passed  
      کامیاب

174.  Review  
      زیر جائزہ

175.  Declined  
      مسترد

176.  No checks in this range.  
      اس مدت میں کوئی ٹیسٹ نہیں۔

177.  View reports  
      رپورٹس دیکھیں

### Staff enrolment

178. Sign out and go back  
     سائن آؤٹ کریں اور واپس جائیں

### Register patient

179. No active branch is available for registration.  
     رجسٹریشن کے لیے کوئی فعال برانچ دستیاب نہیں۔

180. Could not load the branch list.  
     برانچوں کی فہرست لوڈ نہیں ہو سکی۔

### Patient details

181. Record not available  
     ریکارڈ دستیاب نہیں

### New invoice

182. Tests sold only in a panel are not listed here. Add the panel instead.  
     جو ٹیسٹ صرف پینل میں دستیاب ہیں وہ یہاں درج نہیں۔ اس کے بجائے پینل شامل کریں۔

183. This patient's referral partner is no longer active. Ask a Manager to create this invoice.  
     اس مریض کا ریفرل پارٹنر اب فعال نہیں ہے۔ یہ انوائس بنانے کے لیے مینیجر سے کہیں۔

### Invoice details

184. This invoice cannot be cancelled any more. If a sample was collected, a Manager or Owner must cancel the sample first. If a payment was recorded, a Manager or Owner can refund it.  
     یہ انوائس اب منسوخ نہیں ہو سکتی۔ اگر سیمپل لیا جا چکا ہے تو پہلے مینیجر یا مالک سیمپل منسوخ کرے۔ اگر ادائیگی درج ہے تو مینیجر یا مالک رقم واپس کر سکتا ہے۔

### Samples: actions

185. Open now  
     ابھی کھولیں

### Samples

186. Collect  
     نمونہ لیں

### Samples list

187. Route (From / To)  
     راستہ (سے / تک)

188. Filter by transfer direction  
     منتقلی کی سمت کے مطابق فلٹر کریں

189. Filter by branch  
     برانچ کے مطابق فلٹر کریں

190. Filter by status  
     حیثیت کے مطابق فلٹر کریں

191. Sort order  
     ترتیب

### Sample details

192. Keep transfer  
     منتقلی برقرار رکھیں

193. There is nothing to do for this sample right now.  
     اس نمونے کے لیے فی الحال کوئی کارروائی درکار نہیں۔

### Sample labels

194. No samples selected  
     کوئی نمونہ منتخب نہیں

195. Choose one or more samples in the list, then select Print labels.  
     فہرست میں ایک یا زیادہ نمونے منتخب کریں، پھر لیبل پرنٹ کریں۔

196. Back to samples  
     نمونوں پر واپس

### Result entry

197. All rows are saved together. If one row is not valid, nothing is saved. The sample then moves to In process.  
     تمام قطاریں ایک ساتھ محفوظ ہوتی ہیں۔ اگر ایک قطار درست نہ ہو تو کچھ محفوظ نہیں ہوتا۔ اس کے بعد نمونہ «زیر عمل» ہو جاتا ہے۔

198. Critical: < {{low}} or > {{high}}  
     critical: < {{low}} یا > {{high}}

199. Critical: < {{low}}  
     critical: < {{low}}

200. Critical: > {{high}}  
     critical: > {{high}}

201. Leave without saving?  
     محفوظ کیے بغیر واپس جائیں؟

202. Leave without saving  
     محفوظ کیے بغیر جائیں

203. Keep editing  
     ترمیم جاری رکھیں

204. Enter results  
     نتائج درج کریں

### Result details

205. This result already has a decision, so it cannot be decided again. Use Amend result to correct an approved value.  
     اس نتیجے کا فیصلہ ہو چکا ہے، اس لیے دوبارہ فیصلہ نہیں ہو سکتا۔ منظور شدہ قدر درست کرنے کے لیے نتیجے میں ترمیم کریں۔

### Report details

206. No flag  
     کوئی نشان نہیں

### Reports: analytics

207. The file could not be exported. Try again.  
     فائل ایکسپورٹ نہیں ہو سکی۔ دوبارہ کوشش کریں۔

208. (same on {{count}} other days)  
     (مزید {{count}} دن برابر)

### Share ledger

209. Filter by month, as YYYY-MM  
     مہینے کے مطابق فلٹر کریں، YYYY-MM

### Settings: staff

210. Staff passwords  
     عملے کے پاس ورڈ

211. There are no staff accounts to reset.  
     ری سیٹ کے لیے عملے کا کوئی اکاؤنٹ نہیں۔

212. Staff member  
     عملے کا رکن

213. Actions  
     کارروائیاں

214. Working…  
     کام جاری ہے…

### Settings: test panels

215. Test panels  
     ٹیسٹ پینلز

216. Individual tests  
     انفرادی ٹیسٹ

217. Test panels  
     ٹیسٹ پینلز

## C. Critical notification form (PR #97)

These strings arrive with PR #97.

### Result details

218. Record critical notification  
     تشویشناک نتیجے کی اطلاع درج کریں

219. Approved {{hours}} h {{minutes}} min ago, not yet notified  
     منظوری کو {{hours}} گھنٹے {{minutes}} منٹ ہو گئے، ابھی اطلاع نہیں دی گئی

220. Who was notified (full name)  
     کس کو اطلاع دی گئی (پورا نام)

221. When (Pakistan time)  
     کب (پاکستان کا وقت)

222. Did they read the result back?  
     کیا انہوں نے نتیجہ دہرا کر سنایا؟

223. Record notification  
     اطلاع درج کریں

224. Critical notification recorded.  
     تشویشناک نتیجے کی اطلاع درج ہو گئی۔

225. Enter the full name. A first name alone is not enough.  
     پورا نام لکھیں۔ صرف پہلا نام کافی نہیں۔

226. Enter the date and time of the notification.  
     اطلاع کی تاریخ اور وقت درج کریں۔

227. The notification time cannot be in the future.  
     اطلاع کا وقت مستقبل میں نہیں ہو سکتا۔

228. Choose whether the result was read back.  
     بتائیں کہ نتیجہ دہرایا گیا یا نہیں۔

229. The notification could not be saved. Try again.  
     اطلاع محفوظ نہیں ہو سکی۔ دوبارہ کوشش کریں۔

## D. WhatsApp inbox (PR #96)

These strings arrive with PR #96. Notes on some of them are in `REVIEW-NEEDED-inbox.md` there.

### Menu

230. WhatsApp Inbox  
     واٹس ایپ ان باکس

### Top bar

231. {{count}} unread WhatsApp conversation  
     واٹس ایپ کی {{count}} نہ پڑھی گئی گفتگو

232. {{count}} unread WhatsApp conversations  
     واٹس ایپ کی {{count}} نہ پڑھی گئی گفتگو

### Edit patient

233. Remove number  
     نمبر ہٹائیں

234. The old number loses access as soon as you save.  
     محفوظ کرتے ہی پرانے نمبر کی رسائی ختم ہو جائے گی۔

235. Also on record; changing or removing the number here replaces these too:  
     یہ نمبر بھی درج ہیں؛ یہاں نمبر بدلنے یا ہٹانے سے یہ بھی ختم ہو جائیں گے:

236. Patient agrees to receive reports on WhatsApp  
     مریض WhatsApp کے ذریعے رپورٹس وصول کرنے پر رضامند ہے

### WhatsApp inbox: general

237. WhatsApp Inbox  
     واٹس ایپ ان باکس

238. Answer patients and see what the bot already told them.  
     مریضوں کو جواب دیں اور دیکھیں کہ بوٹ انہیں کیا بتا چکا ہے۔

239. Loading  
     لوڈ ہو رہا ہے

### WhatsApp inbox: times

240. {{count}}m  
     {{count}} منٹ

241. {{count}}h  
     {{count}} گھنٹے

242. {{count}}d  
     {{count}} دن

### WhatsApp inbox: banner

243. WhatsApp is switched off for this lab. The bot is silent and nothing can be sent.  
     اس لیب کے لیے واٹس ایپ بند ہے۔ بوٹ خاموش ہے اور کچھ بھیجا نہیں جا سکتا۔

244. No WhatsApp number is connected to this lab yet. Messages will appear here once it is.  
     اس لیب سے ابھی کوئی واٹس ایپ نمبر منسلک نہیں۔ منسلک ہونے پر پیغامات یہاں نظر آئیں گے۔

245. Could not check the WhatsApp connection, so sending is paused.  
     واٹس ایپ کنکشن چیک نہیں ہو سکا، اس لیے بھیجنا روک دیا گیا ہے۔

246. Try again  
     دوبارہ کوشش کریں

### WhatsApp inbox: conversation list

247. Conversations  
     گفتگو

248. Search name or number  
     نام یا نمبر تلاش کریں

249. Show  
     دکھائیں

250. All  
     سب

251. Unread  
     نہ پڑھے گئے

252. Waiting  
     منتظر

253. Could not load conversations. Trying again.  
     گفتگو لوڈ نہیں ہو سکی۔ دوبارہ کوشش ہو رہی ہے۔

254. No conversations match.  
     کوئی گفتگو نہیں ملی۔

255. No WhatsApp messages yet.  
     ابھی کوئی واٹس ایپ پیغام نہیں آیا۔

256. Show more  
     مزید دکھائیں

257. {{count}} unread  
     {{count}} نہ پڑھے گئے

258. Waiting {{time}}  
     {{time}} سے منتظر

259. Reply window closes in {{time}}  
     جواب کا وقت {{time}} میں ختم ہوگا

260. Bot:  
     بوٹ:

261. Lab:  
     لیب:

262. Hidden number  
     پوشیدہ نمبر

### WhatsApp inbox: chat

263. Chat  
     چیٹ

264. Choose a conversation to read it.  
     پڑھنے کے لیے کوئی گفتگو منتخب کریں۔

265. This conversation is not available.  
     یہ گفتگو دستیاب نہیں ہے۔

266. Could not load messages. Trying again.  
     پیغامات لوڈ نہیں ہو سکے۔ دوبارہ کوشش ہو رہی ہے۔

267. Back to conversations  
     گفتگو کی فہرست پر واپس

268. Patient details  
     مریض کی تفصیل

269. WhatsApp did not share this number  
     واٹس ایپ نے یہ نمبر نہیں بتایا

270. Messages  
     پیغامات

271. Show earlier messages  
     پرانے پیغامات دکھائیں

272. Bot  
     بوٹ

273. Staff  
     عملہ

274. The bot is answering  
     بوٹ جواب دے رہا ہے

275. {{name}} is handling this. The bot is silent.  
     {{name}} اسے دیکھ رہے ہیں۔ بوٹ خاموش ہے۔

276. Staff are handling this. The bot is silent.  
     عملہ اسے دیکھ رہا ہے۔ بوٹ خاموش ہے۔

277. Take over  
     خود جواب دیں

278. Hand back to bot  
     بوٹ کے حوالے کریں

279. No reply needed  
     جواب کی ضرورت نہیں

280. Secure report link  
     رپورٹ کا محفوظ لنک

281. Write again  
     دوبارہ لکھیں

282. Photo  
     تصویر

283. Voice message  
     وائس میسج

284. Video  
     ویڈیو

285. Document  
     دستاویز

286. Sticker  
     اسٹیکر

287. Location  
     لوکیشن

288. Contact card  
     رابطہ کارڈ

289. Reaction  
     ردعمل

290. Unsupported message  
     یہ پیغام یہاں نہیں دکھایا جا سکتا

291. Sending  
     بھیجا جا رہا ہے

292. Sending  
     بھیجا جا رہا ہے

293. Sent  
     بھیجا گیا

294. Delivered  
     پہنچ گیا

295. Read  
     پڑھ لیا گیا

296. Not sent  
     نہیں بھیجا گیا

297. Not sent: the 24-hour reply window had closed.  
     نہیں بھیجا گیا: جواب دینے کے 24 گھنٹے ختم ہو چکے تھے۔

298. Not delivered: this number cannot receive WhatsApp messages.  
     نہیں پہنچا: یہ نمبر واٹس ایپ پیغام وصول نہیں کر سکتا۔

299. Not sent: the WhatsApp connection needs a new access key. Tell your platform administrator.  
     نہیں بھیجا گیا: واٹس ایپ کنکشن کو نئی access key چاہیے۔ پلیٹ فارم ایڈمن کو بتائیں۔

300. Not sent: the WhatsApp connection is not set up yet.  
     نہیں بھیجا گیا: واٹس ایپ کنکشن ابھی سیٹ نہیں ہوا۔

301. WhatsApp could not be reached, so this may not have been sent.  
     واٹس ایپ تک رسائی نہیں ہو سکی، ممکن ہے یہ پیغام نہ گیا ہو۔

302. Sending was interrupted, so this may not have been sent.  
     بھیجنے کا عمل رک گیا، ممکن ہے یہ پیغام نہ گیا ہو۔

303. Not sent: WhatsApp was switched off.  
     نہیں بھیجا گیا: واٹس ایپ بند کر دیا گیا تھا۔

304. Not sent. WhatsApp refused this message.  
     نہیں بھیجا گیا۔ واٹس ایپ نے یہ پیغام قبول نہیں کیا۔

305. Not sent: a staff member took over first.  
     نہیں بھیجا گیا: عملے نے پہلے ہی جواب سنبھال لیا تھا۔

### WhatsApp inbox: message box

306. Your reply  
     آپ کا جواب

307. Write a reply  
     جواب لکھیں

308. Free typing is closed  
     خود لکھنا بند ہے

309. Send  
     بھیجیں

310. Templates  
     ٹیمپلیٹس

311. Quick replies  
     فوری جوابات

312. The 24-hour reply window closes in {{time}}. After that, only templates can be sent.  
     جواب دینے کے 24 گھنٹے {{time}} میں ختم ہو جائیں گے۔ اس کے بعد صرف ٹیمپلیٹ بھیجا جا سکے گا۔

313. More than 24 hours since the patient last wrote. Only an approved template can be sent.  
     مریض کے آخری پیغام کو 24 گھنٹے سے زیادہ ہو گئے ہیں۔ اب صرف منظور شدہ ٹیمپلیٹ بھیجا جا سکتا ہے۔

314. Sending is paused  
     بھیجنا رکا ہوا ہے

### WhatsApp inbox: templates

315. Send a template  
     ٹیمپلیٹ بھیجیں

316. Messages WhatsApp has already approved.  
     وہ پیغامات جو واٹس ایپ پہلے ہی منظور کر چکا ہے۔

317. No approved templates yet. Your platform administrator adds them.  
     ابھی کوئی منظور شدہ ٹیمپلیٹ نہیں۔ انہیں پلیٹ فارم ایڈمن شامل کرتا ہے۔

318. Could not load templates.  
     ٹیمپلیٹس لوڈ نہیں ہو سکے۔

319. Blank {{number}}  
     خالی جگہ {{number}}

320. Send template  
     ٹیمپلیٹ بھیجیں

321. Sending  
     بھیجا جا رہا ہے

### WhatsApp inbox: patient panel

322. Patient details  
     مریض کی تفصیل

323. Patient  
     مریض

324. Back to chat  
     چیٹ پر واپس

325. Could not load patient details.  
     مریض کی تفصیل لوڈ نہیں ہو سکی۔

326. This number is not on any patient record.  
     یہ نمبر کسی مریض کے ریکارڈ پر نہیں ہے۔

327. The bot will not share reports with it.  
     بوٹ اس نمبر کو رپورٹ نہیں دے گا۔

328. {{count}} patients share this number. Check the MRN before you reply.  
     یہ نمبر {{count}} مریضوں کا مشترکہ ہے۔ جواب دینے سے پہلے MRN چیک کریں۔

329. Phone  
     فون

330. Agrees to WhatsApp  
     واٹس ایپ پر رضامند

331. Needed before reports or templates can be sent.  
     رپورٹ یا ٹیمپلیٹ بھیجنے سے پہلے ضروری ہے۔

332. Recent reports  
     حالیہ رپورٹس

333. No reports yet.  
     ابھی کوئی رپورٹ نہیں۔

334. Recent invoices  
     حالیہ بل

335. No invoices yet.  
     ابھی کوئی بل نہیں۔

336. Voided  
     منسوخ

337. WhatsApp number  
     واٹس ایپ نمبر

### WhatsApp inbox: settings

338. WhatsApp settings  
     واٹس ایپ ترتیبات

339. WhatsApp settings  
     واٹس ایپ ترتیبات

340. No number connected  
     کوئی نمبر منسلک نہیں

341. WhatsApp on  
     واٹس ایپ آن

342. When off, the bot is silent and staff cannot send. Incoming messages are still kept.  
     بند ہونے پر بوٹ خاموش رہتا ہے اور عملہ پیغام نہیں بھیج سکتا۔ آنے والے پیغامات پھر بھی محفوظ رہتے ہیں۔

343. Your platform administrator connects the number first.  
     پہلے پلیٹ فارم ایڈمن نمبر منسلک کرتا ہے۔

344. Opening hours  
     لیب کے اوقات

345. The bot gives this to patients who ask for timings.  
     اوقات پوچھنے والے مریضوں کو بوٹ یہی بتاتا ہے۔

346. English  
     انگریزی

347. Urdu  
     اردو

348. Saved.  
     محفوظ ہو گیا۔

349. Quick replies  
     فوری جوابات

350. No quick replies yet.  
     ابھی کوئی فوری جواب نہیں۔

351. Delete {{title}}  
     {{title}} حذف کریں

352. Short name  
     مختصر نام

353. Message  
     پیغام

354. Language  
     زبان

355. English  
     انگریزی

356. Urdu  
     اردو

357. Roman Urdu  
     رومن اردو

358. Add quick reply  
     فوری جواب شامل کریں

### WhatsApp inbox: error messages

359. The 24-hour reply window has closed. Send a template instead.  
     جواب دینے کے 24 گھنٹے ختم ہو گئے ہیں۔ اس کی جگہ ٹیمپلیٹ بھیجیں۔

360. Not everyone on this number has agreed to WhatsApp messages. Record it in the patient details first.  
     اس نمبر کے سب مریضوں نے واٹس ایپ پیغامات کی رضامندی نہیں دی۔ پہلے مریض کی تفصیل میں رضامندی درج کریں۔

361. WhatsApp is switched off for this lab.  
     اس لیب کے لیے واٹس ایپ بند ہے۔

362. Fill in every blank in the template.  
     ٹیمپلیٹ کی ہر خالی جگہ بھریں۔

363. This template is no longer available.  
     یہ ٹیمپلیٹ اب دستیاب نہیں ہے۔

364. This send was already used for a different message. Check the chat, then send again.  
     یہ ارسال کسی اور پیغام کے لیے استعمال ہو چکا ہے۔ چیٹ دیکھیں، پھر دوبارہ بھیجیں۔

365. No WhatsApp number is connected yet.  
     ابھی کوئی واٹس ایپ نمبر منسلک نہیں ہے۔

366. The quick reply list is full. Delete one first.  
     فوری جوابات کی فہرست بھر گئی ہے۔ پہلے ایک حذف کریں۔

367. This needs the 6-digit code from your authenticator app.  
     اس کام کے لیے authenticator ایپ کا 6 ہندسوں کا کوڈ درکار ہے۔
