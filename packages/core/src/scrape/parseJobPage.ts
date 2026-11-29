export type JobDetail = {
  title: string;
  employmentType: string;
  salary: string;
  hoursPerWeek: string;
  description: string;
  pageText: string;
};

const toText = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr|dt|dd)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#60;/g, '<')
    .replace(/&#62;/g, '>')
    .replace(/&times;/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

// Value following a label such as TYPE OF WORK; adjust labels if the site changes.
const grab = (text: string, label: string) =>
  text
    .match(
      new RegExp(String.raw`(?:${label})\s*:?\s*\n?\s*([^\n]{1,80})`, 'i'),
    )?.[1]
    ?.trim() ?? '';

export function parseJobPage(html: string, fallbackTitle: string): JobDetail {
  const text = toText(html);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const employmentType = grab(text, 'TYPE OF WORK');
  const salary = grab(text, 'WAGE / SALARY|SALARY');
  const hoursPerWeek = grab(text, 'HOURS PER WEEK');
  // The posting sits between JOB OVERVIEW and the footer (VIEW OTHER JOB POSTS / SHARE THIS POST).
  const ov = text.indexOf('JOB OVERVIEW');
  let body = ov >= 0 ? text.slice(ov + 'JOB OVERVIEW'.length) : text;
  const end = body.search(/VIEW OTHER JOB POSTS|SHARE THIS POST/);
  if (end > 0) body = body.slice(0, end);
  body = body.trim();
  const header = `Type of work: ${employmentType || '?'}\nSalary: ${salary || '?'}\nHours per week: ${hoursPerWeek || '?'}\n\n`;
  return {
    title: (h1 && toText(h1)) || fallbackTitle,
    employmentType,
    salary,
    hoursPerWeek,
    description: body.slice(0, 1500),
    pageText: (header + body).slice(0, 6000),
  };
}
