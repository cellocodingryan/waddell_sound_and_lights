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
  handled?: boolean;
  is_filtered?: boolean;
  filter_reasons?: string[];
  email_message_id?: string | null;
};
