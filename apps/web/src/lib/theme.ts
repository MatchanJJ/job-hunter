export const THEME_KEY = 'theme';

/** Runs in <head> before paint: applies a saved choice; without one, CSS follows the device. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;
