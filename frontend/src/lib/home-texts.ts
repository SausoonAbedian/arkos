import { HOME_TEXTS, type HomeTexts } from "@/content/home-texts";
import { getRemembered } from "./remembered";

/** The homepage's texts as they are right now, with the changes from Admin. */
export const getHomeTexts = async (): Promise<HomeTexts> => ({ ...HOME_TEXTS, ...(await getRemembered<Partial<HomeTexts>>("text", {})) });
