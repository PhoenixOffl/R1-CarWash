import { requireSession } from "@/lib/auth/session";
import RegisterForm from "./RegisterForm";
export default async function RegisterPage() { await requireSession(); return <RegisterForm />; }
