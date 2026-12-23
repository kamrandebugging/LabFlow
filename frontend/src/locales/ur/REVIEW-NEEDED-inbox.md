# REVIEW-NEEDED — inbox namespace and bot replies

Owner (native speaker) reviews this list before merge. Do not hide uncertainty.

| Key                  | English source                     | Urdu used                         | Why unsure                                                                        |
| -------------------- | ---------------------------------- | --------------------------------- | --------------------------------------------------------------------------------- |
| `title`              | WhatsApp Inbox                     | واٹس ایپ ان باکس                  | "ان باکس" is a loanword; "پیغامات" is the plainer choice.                         |
| `chat.take_over`     | Take over                          | خود جواب دیں                      | Rendered as "answer yourself"; there is no short verb for taking over from a bot. |
| `chat.hand_back`     | Hand back to bot                   | بوٹ کے حوالے کریں                 | "بوٹ" may be unfamiliar to older staff.                                           |
| `chat.handled_by`    | {{name}} is handling this          | {{name}} اسے دیکھ رہے ہیں         | Plural-respectful form avoids guessing gender.                                    |
| `chat.mark_answered` | No reply needed                    | جواب کی ضرورت نہیں                | Reads as a statement, not a button.                                               |
| `list.waiting`       | Waiting {{time}}                   | {{time}} سے منتظر                 | Terse; "انتظار میں" is the alternative.                                           |
| `list.closing`       | Reply window closes in {{time}}    | جواب کا وقت {{time}} میں ختم ہوگا | "Window" has no short Urdu equivalent.                                            |
| `time.h`             | {{count}}h                         | {{count}} گھنٹے                   | Reads "1 گھنٹے" for one hour.                                                     |
| `patient.opt_in`     | Agrees to WhatsApp                 | واٹس ایپ پر رضامند                | Consent wording; please check it is clear.                                        |
| Bot replies          | `backend/apps/whatsapp/replies.py` | Urdu and Roman Urdu               | Patients read these. Check every line, the clinical refusal first.                |
