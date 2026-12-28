export type Message = {
  id: string | number;
  from_email: string;
  to_email?: string;
  first_name: string | null;
  last_name: string | null;
  subject: string | null;
  body: string;
  created_at: string;
  direction?: "sent" | "received";
  delivery_channel?: 'email' | 'platform';
  handled?: boolean;
  is_filtered?: boolean;
  filter_reasons?: string[];
  sent_at?: string;
  new_text?: string;
  display_body?: string;
  quoted_messages?: QuotedEmail[];
  has_quoted_history?: boolean;
  has_raw_email?: boolean;
  email_to_header?: string | null;
  email_cc_header?: string | null;
  email_message_id?: string | null;
};

export type EmailThread = {
  key: string;
  messages: Message[];
  message_ids?: (string | number)[];
  latest_incoming_id: string | number | null;
  needs_reply: boolean;
  can_draft_reply?: boolean;
  history_incomplete: boolean;
  updated_at?: string;
};

export type QuotedEmail = {
  id: string;
  from_email?: string | null;
  from_label?: string | null;
  to_email?: string | null;
  subject?: string | null;
  sent_at?: string | null;
  date_label?: string | null;
  body: string;
  text: string;
  source: 'embedded_quote';
};
