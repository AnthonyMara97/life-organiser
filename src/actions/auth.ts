"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/lib/auth";
import { localLoginEnabled } from "@/lib/local-login";

export async function signInLocally(data: FormData) {
  if (!localLoginEnabled()) redirect("/login");
  try {
    await signIn("local", {
      username: data.get("username"),
      password: data.get("password"),
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (error instanceof AuthError && error.type === "CredentialsSignin") {
      redirect("/login?error=CredentialsSignin");
    }
    throw error;
  }
}

export async function signInWithGoogle() {
  await signIn("google", { redirectTo: "/" });
}

export async function signOutOfGoogle() {
  await signOut({ redirectTo: "/" });
}
