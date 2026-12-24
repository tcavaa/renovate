/** A product a saved project still uses and the catalogue has deleted: kept, and not for sale (`lib/api/goneProducts`). */
export interface GoneProduct {
  productId: number;
  nameKa: string;
  nameEn: string | null;
  nameRu: string | null;
}
