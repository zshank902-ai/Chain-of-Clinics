export { proxy } from "@backend/middleware/proxy";

export const config = {
  matcher: [
    "/",
    "/book",
    "/book/:path*",
    "/manage",
    "/manage/:path*",
    "/login",
    "/register",
    "/staff",
    "/staff/login",
    "/admin",
    "/admin/:path*",
    "/desk",
    "/desk/:path*",
    "/doctor",
    "/doctor/:path*",
    "/my-appointments",
    "/my-appointments/:path*",
    "/profile",
    "/profile/:path*",
  ],
};
