// Synthetic X11 input helper for the native playtests: click X Y | key NAME | move X Y.
#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
static Display *d;
static Window find_win(Window w) {
    Window root, parent, *kids = NULL; unsigned int n = 0;
    if (!XQueryTree(d, w, &root, &parent, &kids, &n)) return 0;
    for (unsigned int i = 0; i < n; i++) {
        XWindowAttributes a;
        if (XGetWindowAttributes(d, kids[i], &a) && a.map_state == IsViewable && a.width > 400 && a.height > 300) return kids[i];
    }
    for (unsigned int i = 0; i < n; i++) { Window r = find_win(kids[i]); if (r) return r; }
    return 0;
}
static void move_at(int x, int y) {
    Window win = find_win(DefaultRootWindow(d));
    if (!win) return;
    XWarpPointer(d, None, win, 0, 0, 0, 0, x, y); XFlush(d); usleep(60000);
    XEvent ev; memset(&ev, 0, sizeof(ev));
    ev.xmotion.type = MotionNotify; ev.xmotion.display = d; ev.xmotion.window = win; ev.xmotion.root = DefaultRootWindow(d);
    ev.xmotion.time = CurrentTime; ev.xmotion.x = x; ev.xmotion.y = y; ev.xmotion.x_root = x; ev.xmotion.y_root = y; ev.xmotion.same_screen = True;
    XSendEvent(d, win, True, PointerMotionMask, &ev); XFlush(d); usleep(80000);
}
static void click_at(int x, int y) {
    Window win = find_win(DefaultRootWindow(d));
    if (!win) return;
    move_at(x, y);
    XEvent ev; memset(&ev, 0, sizeof(ev));
    ev.xbutton.type = ButtonPress; ev.xbutton.display = d; ev.xbutton.window = win; ev.xbutton.root = DefaultRootWindow(d);
    ev.xbutton.time = CurrentTime; ev.xbutton.x = x; ev.xbutton.y = y; ev.xbutton.x_root = x; ev.xbutton.y_root = y;
    ev.xbutton.button = Button1; ev.xbutton.same_screen = True;
    XSendEvent(d, win, True, ButtonPressMask, &ev); XFlush(d); usleep(50000);
    ev.xbutton.type = ButtonRelease; XSendEvent(d, win, True, ButtonReleaseMask, &ev); XFlush(d); usleep(90000);
}
static void key_press(KeySym ks) {
    Window win = find_win(DefaultRootWindow(d));
    if (!win) return;
    XKeyEvent ke; memset(&ke, 0, sizeof(ke));
    ke.display = d; ke.window = win; ke.root = DefaultRootWindow(d); ke.time = CurrentTime; ke.same_screen = True;
    ke.keycode = XKeysymToKeycode(d, ks);
    ke.type = KeyPress; XSendEvent(d, win, True, KeyPressMask, (XEvent*)&ke); XFlush(d); usleep(60000);
    ke.type = KeyRelease; XSendEvent(d, win, True, KeyReleaseMask, (XEvent*)&ke); XFlush(d); usleep(90000);
}
int main(int argc, char **argv) {
    d = XOpenDisplay(NULL);
    if (!d) return 1;
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "click") && i + 2 < argc) { click_at(atoi(argv[i+1]), atoi(argv[i+2])); i += 2; }
        else if (!strcmp(argv[i], "move") && i + 2 < argc) { move_at(atoi(argv[i+1]), atoi(argv[i+2])); i += 2; }
        else if (!strcmp(argv[i], "key") && i + 1 < argc) { key_press(XStringToKeysym(argv[i+1])); i++; }
    }
    XCloseDisplay(d); return 0;
}
